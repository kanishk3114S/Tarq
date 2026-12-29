import { inTransaction } from '../../platform/db.js';

const STILL_LISTENING = ['transcribing', 'analyzing'];
const ENDING_LIMIT_MS = 2 * 60_000;
const BATCH = 100;

/**
 * The end of a debate, the same for every mode (PRD 8.1): nothing that was said is lost, and somebody who said
 * nothing gets no report.
 * @param {any} dependencies
 */
export function createClosing({ db, debates, turns, recordings, evaluations, lifecycle, events, own }) {
  const announce = (debate) =>
    events.publishOnce(debate._id, `status:${debate.version}`, 'debate.status', {
      status: debate.status,
      reason: debate.end_reason,
    });

  /** From `ending` to a report, or to `completed` when there is nothing to judge. */
  async function conclude(debate, requestId, session) {
    if (debate.live_state) {
      // A step that is still open belongs to a discussion. Whoever works on it finds out and stops.
      const left = debate.mode === 'group' ? { step: null, speaking: null, window_ends_at: null } : {};
      const live = { ...debate.live_state, ...left, phase: 'over', offer: null };
      await debates.touch(debate._id, { live_state: live }, session);
    }
    let ending = debate;
    if (debate.status !== 'ending') {
      const move = { to: 'ending', actor: 'user', reason: 'user_ended', requestId };
      ending = await lifecycle.transition(debate, move, session);
    }
    await recordings.debateOver(ending, session);
    const spoken = await turns.spoken(debate._id, session);
    if (spoken.some(({ participant }) => participant === 'user')) {
      await evaluations.begin(ending, { checked: false, requestId, actor: 'system' }, session);
      return;
    }
    const changes = { end_reason: 'nothing_said' };
    const move = { to: 'completed', actor: 'system', reason: 'nothing_said', requestId, changes };
    await lifecycle.transition(ending, move, session);
  }

  return {
    conclude,
    announce,
    /** @param {any} userId @param {string} id @param {{version: number}} body @param {string} requestId */
    async end(userId, id, { version }, requestId) {
      const debate = await own(userId, id, version);
      await inTransaction(db, async (session) => {
        const move = { to: 'ending', actor: 'user', reason: 'user_ended', requestId };
        const ending = await lifecycle.transition(debate, move, session);
        const open = await turns.open(id, session);
        // Words that are being read right now finish first, and the worker concludes.
        if (open && STILL_LISTENING.includes(open.state)) return;
        if (open?.state === 'uploading') await turns.update(open._id, { state: 'cancelled', is_open: false }, session);
        else if (open) await turns.update(open._id, { state: 'completed', is_open: false }, session);
        const reply = await turns.newestReply(id, session);
        if (reply) await turns.advance(reply._id, ['generating_response'], { state: 'cancelled' }, session);
        await conclude(ending, requestId, session);
      });
      evaluations.hurry(requestId);
      const now = await own(userId, id);
      await announce(now);
      return now;
    },
    /** A worker that died while a debate was ending (TURN-06). @param {string} requestId */
    async sweep(requestId) {
      for (const debate of await debates.idle('ending', new Date(Date.now() - ENDING_LIMIT_MS), BATCH)) {
        if (await turns.busy(debate._id)) continue;
        await inTransaction(db, async (session) => conclude(await debates.get(debate._id), requestId, session));
      }
    },
  };
}
