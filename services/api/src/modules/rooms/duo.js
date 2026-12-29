import { AppError } from '../../platform/errors.js';
import { wordsOf } from '../../platform/words.js';

const MINUTE_MS = 60_000;
const EASIER = { advanced: 'intermediate', intermediate: 'beginner' };
const STREAK_FOR_OFFER = 2;
export const EMPTY_LEDGER = Object.freeze({
  schema_version: 1,
  user_claims: [],
  agent_claims: [],
  open_questions: [],
  obligations: [],
  moves_used: [],
  summary: '',
});

/**
 * The rules of a DUO debate (PRD 15): whose turn it is, which round, and when it is over. No model decides any of it.
 * @param {any} dependencies
 */
export function createDuo({ debates, turns, outbox, limits, lifecycle, conclude, now = Date.now }) {
  /** @param {any} debate @param {any} turn @param {string} requestId @param {import('mongoose').ClientSession} session */
  const enqueue = (turn, requestId, session) =>
    outbox.add(
      {
        queue: 'turn',
        name: 'reply',
        job_id: `reply.${turn._id}.${turn.attempt}`,
        payload: { request_id: requestId, resource_id: turn._id },
      },
      session,
    );
  /** A row for the answer, before anybody thinks about it. */
  async function askFor(debate, { round, replyTo = null }, requestId, session) {
    const row = {
      participant: 'opponent',
      input_type: 'generated',
      state: 'generating_response',
      is_open: false,
      round,
      reply_to_turn_id: replyTo,
      audio_status: debate.config.voice ? 'pending' : 'none',
    };
    const turn = await debates.addTurn(debate.user_id, debate._id, row, session);
    if (!turn) throw lifecycle.conflict();
    await enqueue(turn, requestId, session);
  }
  const timeIsUp = (live) => live.ends_at !== null && now() >= new Date(live.ends_at).getTime();

  return {
    /** Round 0 (PRD 15.1). In the transaction that starts the debate. */
    async started(debate, requestId, session) {
      const live = {
        phase: 'opening',
        ends_at: new Date(now() + limits.duo.wall_clock_minutes * MINUTE_MS * (debate.time_factor ?? 1)).toISOString(),
        off_topic_streak: 0,
        offer: null,
        ledger: EMPTY_LEDGER,
      };
      const next = await debates.touch(debate._id, { live_state: live }, session);
      await askFor(next, { round: 0 }, requestId, session);
    },
    /** A pause does not use up the time. @param {any} debate */
    resumed(debate) {
      const live = debate.live_state;
      if (!live?.ends_at) return {};
      const away = now() - debate.last_activity_at.getTime();
      return { live_state: { ...live, ends_at: new Date(new Date(live.ends_at).getTime() + away).toISOString() } };
    },

    /** Is it this person's turn, and which one? @param {any} debate @param {any} body @param {import('mongoose').ClientSession} session */
    async admit(debate, body, session) {
      const live = debate.live_state;
      const last = await turns.newestReply(debate._id, session);
      if (last?.state === 'generating_response') {
        throw new AppError('NOT_YOUR_TURN', 'Your opponent is still answering.', { retryable: true });
      }
      if (last?.state === 'failed') {
        if (last.round === 0) {
          throw new AppError('NOT_YOUR_TURN', 'Your opponent has not opened yet. Try the opening again.');
        }
        // DUO-17: another try in other words takes the place of the answer that never came.
        await turns.update(last._id, { state: 'cancelled', retryable: false }, session);
      }
      if (live.phase === 'over') throw lifecycle.conflict();
      const closing = live.phase === 'closing' || body.is_closing === true || timeIsUp(live);
      if (body.is_closing && debate.rounds_completed === 0) {
        throw new AppError('NOT_YOUR_TURN', 'Answer your opponent at least once before you close.');
      }
      if (closing && live.phase !== 'closing') {
        await debates.touch(debate._id, { live_state: { ...live, phase: 'closing' } }, session);
      }
      return { round: closing ? null : debate.rounds_completed + 1, is_closing: closing };
    },

    /** What a person said is known. The opponent answers, unless this was the closing statement. */
    async words(debate, turn, requestId, session) {
      const said = [...(await turns.spoken(debate._id, session)).filter(({ _id: id }) => id !== turn._id), turn]
        .filter(({ participant }) => participant === 'user')
        .reduce((sum, { content }) => sum + wordsOf(content).length, 0);
      const closed = { state: 'completed', is_open: false };
      const next = await debates.touch(debate._id, { enough_words: said >= limits.scoring.min_words }, session);
      if (next.status === 'ending' || turn.is_closing) {
        await turns.update(turn._id, closed, session);
        await conclude(next, requestId, session);
        return;
      }
      // Paused while the words were on their way: they are answered when the debate goes on.
      if (next.status !== 'active') {
        await turns.update(turn._id, { ...closed, state: 'ready' }, session);
        return;
      }
      await turns.update(turn._id, { state: 'generating_response' }, session);
      await askFor(next, { round: turn.round, replyTo: turn._id }, requestId, session);
    },
    /** TURN-03: the answer failed, and nothing before it is done again. */
    async reply(debate, turn, clean, requestId, session) {
      const changes = { ...clean, state: 'generating_response', content: '', audio: [] };
      const next = await turns.again(turn._id, changes, session);
      if (!next) throw lifecycle.conflict();
      if (turn.reply_to_turn_id) {
        await turns.update(turn.reply_to_turn_id, { state: 'generating_response', is_open: true }, session);
      }
      await debates.touch(debate._id, {}, session);
      await enqueue(next, requestId, session);
    },
    /** Words that were heard during a pause. @param {any} debate @param {string} requestId @param {import('mongoose').ClientSession} session */
    async catchUp(debate, requestId, session) {
      const spoken = await turns.spoken(debate._id, session);
      const last = spoken.at(-1);
      if (last?.participant !== 'user' || last.state !== 'ready') return;
      await turns.update(last._id, { state: 'generating_response', is_open: true }, session);
      await askFor(debate, { round: last.round, replyTo: last._id }, requestId, session);
    },

    /**
     * An answer is complete: the round counts, and the next turn opens (FLOW-04).
     * @param {any} debate @param {any} turn @param {{ledger: object, off_topic: boolean, is_full: boolean}} outcome `is_full`: this debate has cost all it may (PRD 56.3).
     */
    async answered(debate, turn, { ledger, off_topic: offTopic, is_full: isFull }, session) {
      const live = debate.live_state;
      const rounds = Math.max(debate.rounds_completed, turn.round);
      const streak = offTopic ? live.off_topic_streak + 1 : 0;
      const last = rounds >= debate.config.rounds || timeIsUp(live) || isFull;
      const phase = live.phase === 'closing' || (turn.round > 0 && last) ? 'closing' : 'rounds';
      const offer = streak >= STREAK_FOR_OFFER && phase === 'rounds' ? 'end_or_easier' : null;
      const next = { ...live, phase, offer, off_topic_streak: streak, ledger };
      await debates.touch(debate._id, { live_state: next, rounds_completed: rounds }, session);
      if (turn.reply_to_turn_id) {
        await turns.update(turn.reply_to_turn_id, { state: 'completed', is_open: false }, session);
      }
    },
    /** DUO-06. @param {any} debate */
    async easier(debate) {
      const difficulty = EASIER[debate.difficulty];
      if (debate.status !== 'active' || !debate.live_state?.offer) throw lifecycle.conflict();
      const live = { ...debate.live_state, offer: null, off_topic_streak: 0 };
      return debates.touch(debate._id, { live_state: live, ...(difficulty ? { difficulty } : {}) });
    },
  };
}
