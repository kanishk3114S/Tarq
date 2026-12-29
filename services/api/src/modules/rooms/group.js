import { AppError } from '../../platform/errors.js';
import { inTransaction } from '../../platform/db.js';
import { changeRatio, wordsOf } from '../../platform/words.js';
import { assertFits, turnLimits } from '../turns/rules.js';
import { AGENTS, newDiscussion, stepFor } from './discussion-state.js';

const MINUTE_MS = 60_000;
/** Clocks differ a little between a phone and a server. */
const EARLY_MS = 1000;
const STUCK_MS = 3 * MINUTE_MS;
const BATCH = 200;
const MORE_TIME = 1.5;
const QUOTE_SPACE = /\s+/g;
const plain = (text) => text.replace(QUOTE_SPACE, ' ').trim();

/**
 * The person's side of a GROUP discussion (PRD 16): their window, hand, pass and words. Who speaks is decided in
 * Python by plain rules. Every change here leaves one step behind, and `discuss.js` takes it from there.
 * @param {any} dependencies
 */
export function createGroup(dependencies) {
  const {
    db,
    debates,
    turns,
    transcripts,
    outbox,
    limits,
    lifecycle,
    conclude,
    own,
    hurry,
    now = Date.now,
  } = dependencies;
  const rules = limits.group;
  const idleMs = limits.lifecycle.pause_after_minutes * MINUTE_MS;
  const iso = (at = now()) => new Date(at).toISOString();
  const waiting = () =>
    new AppError('NOT_YOUR_TURN', 'Somebody is speaking. Raise your hand and you are next.', { retryable: true });

  /** Save the step and its job together, so neither exists alone (JOB-06). */
  async function begin(debate, event, requestId, session, changes = {}) {
    const step = stepFor(event, now());
    const live = { ...debate.live_state, ...changes, step, speaking: null, window_ends_at: null };
    const saved = await debates.touch(debate._id, { live_state: live }, session);
    if (!saved) throw lifecycle.conflict();
    await enqueue(saved, requestId, session);
    return saved;
  }
  const enqueue = ({ _id: id, live_state: { step } }, requestId, session) =>
    outbox.add(
      {
        queue: 'turn',
        name: 'discuss',
        job_id: `discuss.${id}.${step.id}`,
        payload: { request_id: requestId, resource_id: id },
      },
      session,
    );
  const hasFloor = (live) => !live.step && live.group.is_user_window_open;

  async function answered(debate, body) {
    if (!body.reply_to_turn_id) return { reply_to_turn_id: null, quote: null };
    const wrong = (field, message) =>
      new AppError('VALIDATION_ERROR', message, { details: [{ field, issue: 'unknown' }] });
    const turn = await turns.find(debate.user_id, debate._id, body.reply_to_turn_id);
    if (!turn || !AGENTS.includes(turn.participant)) throw wrong('reply_to_turn_id', 'You can answer Agent A or B.');
    const quote = body.quote ? plain(body.quote) : null;
    if (quote && !plain(turn.content).includes(quote)) throw wrong('quote', 'Those words are not in that message.');
    return { reply_to_turn_id: turn._id, quote };
  }

  /** The words are final: they are said, and somebody has to answer them. */
  async function say(debate, turn, requestId, session) {
    const others = (await turns.spoken(debate._id, session)).filter(({ _id: id }) => id !== turn._id);
    const said = [...others, turn]
      .filter(({ participant }) => participant === 'user')
      .reduce((sum, { content }) => sum + wordsOf(content).length, 0);
    await turns.update(turn._id, { state: 'completed', is_open: false }, session);
    const next = await debates.touch(debate._id, { enough_words: said >= limits.scoring.min_words }, session);
    if (next.status === 'ending') {
      await conclude(next, requestId, session);
      return;
    }
    const event = { type: 'user_turn', turn_id: turn._id };
    await begin(next, event, requestId, session, { user_active_at: iso(), hand_raised: false });
  }

  /** GROUP-08: nobody is there, so nothing more is bought. A window that ran out opens again on return. */
  const rest = ({ _id: id }, requestId) =>
    inTransaction(db, async (session) => {
      const debate = await debates.lock(id, session);
      const live = debate?.live_state;
      // Somebody came back at this very moment, which is the better outcome.
      if (debate?.status !== 'active' || !live || !isIdle(live)) return null;
      const step = live.step?.event.reason === 'time_up' ? null : live.step;
      const changes = { live_state: { ...live, step, speaking: null, hand_raised: false } };
      const move = { to: 'paused', actor: 'system', reason: 'inactive', requestId, changes };
      return lifecycle.transition(debate, move, session);
    });
  const isIdle = (live) => now() - Date.parse(live.user_active_at) >= idleMs;

  /** Another way out of a failure: what failed goes, and the step is put again. */
  async function restart(debate, event, requestId, session, changes) {
    await turns.dropFailed(debate._id, session);
    return begin(debate, event, requestId, session, { user_active_at: iso(), ...changes });
  }

  return {
    isIdle,
    rest,
    /** @param {any} debate @param {string} requestId @param {import('mongoose').ClientSession} session @param {any} user */
    async started(debate, requestId, session, user) {
      const live = {
        phase: 'opening',
        offer: null,
        ends_at: iso(now() + rules.wall_clock_minutes * MINUTE_MS),
        group: newDiscussion(debate.config.rounds),
        window_factor: user.settings.accessibility.more_time ? MORE_TIME : 1,
        window_ends_at: null,
        user_active_at: iso(),
        hand_raised: false,
        speaking: null,
        spent_tokens: 0,
      };
      await begin({ ...debate, live_state: live }, { type: 'open' }, requestId, session);
    },
    /** A pause does not use up time, and the person gets a whole window again. @param {any} debate */
    resumed(debate) {
      const live = debate.live_state;
      if (!live?.ends_at) return {};
      const away = now() - debate.last_activity_at.getTime();
      const ends_at = iso(Date.parse(live.ends_at) + away);
      const window_ends_at = hasFloor(live) ? this.windowEnd(live) : null;
      return { live_state: { ...live, ends_at, window_ends_at, user_active_at: iso() } };
    },
    /** What was asked before the pause is asked again. */
    async catchUp(debate, requestId, session) {
      if (!debate.live_state?.step) return;
      await restart(debate, debate.live_state.step.event, requestId, session, {});
    },
    /** @param {any} live */
    windowEnd: (live) => {
      const seconds = live.group.stage === 'closing' ? rules.closing_seconds : rules.window_seconds;
      return iso(now() + seconds * live.window_factor * 1000);
    },

    /** @param {any} debate @param {any} body */
    async admit(debate, body) {
      const live = debate.live_state;
      if (live.phase === 'over') throw lifecycle.conflict();
      if (!hasFloor(live)) throw waiting();
      return {
        round: live.group.round,
        is_closing: live.group.stage === 'closing',
        mentions: body.mentions ?? [],
        message_number: live.group.message_number + 1,
        ...(await answered(debate, body)),
      };
    },
    /** GROUP-06: what was heard is shown first and goes out when the person sends it. What was typed goes now. */
    async words(debate, turn, requestId, session) {
      if (turn.input_type === 'voice' && debate.status !== 'ending') {
        await turns.update(turn._id, { state: 'waiting_for_user' }, session);
        return;
      }
      await say(debate, turn, requestId, session);
    },
    /** @param {any} debate @param {any} turn @param {{content?: string}} body @param {string} requestId */
    async send(debate, turn, { content }, requestId) {
      if (turn.state === 'completed') return;
      if (turn.state !== 'waiting_for_user' || debate.status !== 'active') throw lifecycle.conflict();
      const text = content === undefined ? turn.content : content.trim();
      assertFits({ input_type: 'text', content: text }, turnLimits(debate, limits, turn.is_closing));
      await inTransaction(db, async (session) => {
        const next = await turns.advance(
          turn._id,
          ['waiting_for_user'],
          { state: 'analyzing', content: text },
          session,
        );
        if (!next) return;
        const heard = text === turn.content ? null : await transcripts.ofTurn(turn._id);
        if (heard) {
          const change_ratio = changeRatio(heard.original_text, text);
          await transcripts.correct(heard._id, { corrected_text: text, change_ratio }, session);
        }
        await say(await debates.get(debate._id), next, requestId, session);
      });
    },
    /** What was heard is thrown away before anybody saw it. The window opens again. */
    async discard(debate, turn) {
      if (turn.state === 'cancelled') return;
      if (turn.state !== 'waiting_for_user') throw lifecycle.conflict();
      await inTransaction(db, async (session) => {
        const gone = { state: 'cancelled', is_open: false };
        if (!(await turns.advance(turn._id, ['waiting_for_user'], gone, session))) return;
        const window_ends_at = this.windowEnd(debate.live_state);
        const changes = { 'live_state.window_ends_at': window_ends_at, 'live_state.user_active_at': iso() };
        await debates.touch(debate._id, changes, session);
      });
    },

    /** GROUP-02. After the message that is being written, the person is next. @param {any} userId @param {string} id @param {{raised: boolean}} body @param {string} requestId */
    async hand(userId, id, { raised }, requestId) {
      await own(userId, id);
      await inTransaction(db, async (session) => {
        const debate = await debates.lock(id, session);
        const live = debate?.live_state;
        if (debate?.mode !== 'group' || debate.status !== 'active' || !live) throw lifecycle.conflict();
        if (hasFloor(live)) return;
        if (live.group.stage === 'closing') {
          throw new AppError('NOT_YOUR_TURN', 'These are the closing lines. The discussion ends after them.');
        }
        if (raised && (await turns.hasFailed(id, session))) {
          await restart(debate, { type: 'hand' }, requestId, session, { hand_raised: false });
          return;
        }
        const changes = { 'live_state.hand_raised': raised, 'live_state.user_active_at': iso() };
        await debates.touch(id, changes, session);
      });
      hurry(requestId);
    },
    /** GROUP-07. @param {any} userId @param {string} id @param {{reason: 'pass' | 'time_up'}} body @param {string} requestId */
    async pass(userId, id, { reason }, requestId) {
      const debate = await own(userId, id);
      const live = debate.live_state;
      if (debate.mode !== 'group' || debate.status !== 'active' || !live) throw lifecycle.conflict();
      const isTimer = reason === 'time_up';
      if (!hasFloor(live)) {
        if (isTimer) return; // Another tab said it already.
        throw waiting();
      }
      if (isTimer && now() < Date.parse(live.window_ends_at) - EARLY_MS) throw waiting();
      if (isTimer && isIdle(live)) {
        await rest(debate, requestId);
        return;
      }
      await inTransaction(db, async (session) => {
        const open = await turns.open(id, session);
        if (open && open.state !== 'uploading') {
          throw new AppError('TURN_IN_PROGRESS', 'Send or discard your words first.', { retryable: true });
        }
        if (open) await turns.update(open._id, { state: 'cancelled', is_open: false }, session);
        const current = await debates.lock(id, session);
        if (current?.status !== 'active' || !hasFloor(current.live_state)) throw waiting();
        await begin(current, { type: 'pass', reason }, requestId, session, isTimer ? {} : { user_active_at: iso() });
      });
      hurry(requestId);
    },

    /** TURN-03: only what failed is asked again. @param {any} debate @param {any} _turn @param {object} _clean */
    async reply({ _id: id }, _turn, _clean, requestId, session) {
      const debate = await debates.lock(id, session);
      const step = debate?.live_state.step;
      if (!step || debate.status !== 'active') throw lifecycle.conflict();
      await restart(debate, step.event, requestId, session, {});
    },
    /** Every minute: nobody is billed for an empty room, and nobody waits for a worker that died. @param {string} requestId @param {(id: string, code: string) => Promise<void>} fail */
    async sweep(requestId, fail) {
      for (const debate of await debates.discussions(BATCH)) {
        const live = debate.live_state;
        if (!live) continue;
        if (isIdle(live)) await rest(debate, requestId);
        else if (live.step && now() - Date.parse(live.step.at) > STUCK_MS) await fail(debate._id, 'PROVIDER_TIMEOUT');
      }
    },
  };
}
