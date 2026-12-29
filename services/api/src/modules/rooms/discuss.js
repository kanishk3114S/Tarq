import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { AGENTS, presentDiscussion, roundsDone, stateToSend } from './discussion-state.js';

const PATH = '/internal/v1/group/next';
const RECENT = 24;
/** A step, the hand that cut it short, and room for one more. */
const MAX_STEPS = 4;
const AGENTS_IN_A_ROW = 2;

/**
 * The agents' side of GROUP (PRD 43.3): run one step until the person is next, and save every message before it is
 * shown (FLOW-01). Python says who speaks. Node owns what was said, the hand and the money.
 * @param {any} dependencies `voices` are the two reviewed voices, or null.
 */
export function createDiscussions(dependencies) {
  const { db, debates, turns, group, usage, spending, ai, events, audio, refOf, conclude } = dependencies;
  const { announce, hurry, voices, limits, logger, switches, spend } = dependencies;
  const publish = (id, key, event, data) => events.publishOnce(id, key, event, data);
  const tellNext = (debate) => {
    const { next, window_ends_at } = presentDiscussion(debate.live_state);
    const key = `next:${debate.live_state.group.message_number}:${next}:${window_ends_at}`;
    return publish(debate._id, key, 'speaker.next', { participant: next ?? 'nobody', window_ends_at });
  };

  async function bodyFor(debate, hasVoice) {
    const { live_state: live, topic } = debate;
    const spoken = (await turns.spoken(debate._id)).filter(({ message_number: at }) => at !== null);
    const { type, turn_id: turnId } = live.step.event;
    const said = type === 'user_turn' ? spoken.find(({ _id: id }) => id === turnId) : null;
    const answered = said?.reply_to_turn_id && spoken.find(({ _id: id }) => id === said.reply_to_turn_id);
    const reply = answered && { turn_id: answered._id, speaker: answered.participant, quote: said.quote };
    const event = said
      ? { type, turn_id: turnId, text: said.content, mentions: said.mentions, reply_to: reply || null }
      : { type };
    return {
      debate_id: debate._id,
      user_ref: refOf(debate.user_id),
      step_id: live.step.id,
      language: debate.language,
      title: topic.title,
      proposition: topic.proposition,
      user_side: debate.user_position,
      careful: topic.sensitivity === 'careful',
      difficulty: debate.difficulty,
      evidence_pack: topic.evidence_pack.slice(0, 10),
      voices: hasVoice ? voices : null,
      event,
      state: stateToSend(live, limits.group.budget_tokens, Date.now(), await spend.debateIsFull(debate._id)),
      recent_messages: spoken.slice(-RECENT).map((turn) => ({
        turn_id: turn._id,
        number: turn.message_number,
        speaker: turn.participant,
        round: turn.round ?? 0,
        text: turn.content,
      })),
    };
  }

  /** The debate as it is now, if this step still is the one that runs and nobody saved this message before. */
  async function current(debate, before, session) {
    const now = await (session ? debates.lock(debate._id, session) : debates.get(debate._id));
    const live = now?.live_state;
    const same = live?.step?.id === debate.live_state.step.id && live.group.message_number === before;
    return same && now.status === 'active' ? now : null;
  }

  /** One message: the turn, the rules' new state and the step that is left, or nothing (DATA-03). */
  async function save(debate, before, line, hasVoice) {
    return inTransaction(db, async (session) => {
      const now = await current(debate, before, session);
      if (!now) return null;
      const { state } = line;
      const isAgent = AGENTS.includes(line.speaker);
      const live = now.live_state;
      // GROUP-02: a hand that is up now takes the floor, so nobody waits for a second message.
      const cuts = live.hand_raised && isAgent && !line.closing && state.agent_messages_in_a_row < AGENTS_IN_A_ROW;
      const turn = line.text
        ? await debates.addTurn(
            debate.user_id,
            debate._id,
            {
              participant: line.speaker,
              input_type: 'generated',
              state: 'ready',
              is_open: false,
              content: line.text,
              round: state.round,
              message_number: state.message_number,
              reply_to_turn_id: line.reply_to_turn_id,
              mentions: line.mentions,
              obligation_ids: line.obligation_ids,
              is_closing: line.closing,
              safety_flags: line.safety ? [line.safety] : [],
              audio_status:
                hasVoice && isAgent ? 'pending' : debate.config.agent_voice && isAgent ? 'unavailable' : 'none',
            },
            session,
          )
        : null;
      const changes = {
        'live_state.group': state,
        'live_state.speaking': null,
        // Whatever happens next, this message is said. A repeated job goes on after it.
        'live_state.step.event': { type: cuts ? 'hand' : 'continue' },
      };
      return { turn, cuts, debate: await debates.touch(debate._id, changes, session) };
    });
  }

  /** The person is next, or it is over. */
  async function finish(debate, before, line, requestId) {
    const done = await inTransaction(db, async (session) => {
      const now = await current(debate, before, session);
      if (!now) return null;
      const { state } = line;
      const live = {
        ...now.live_state,
        group: state,
        phase: state.stage,
        step: null,
        speaking: null,
        hand_raised: false,
      };
      live.window_ends_at = state.is_user_window_open ? group.windowEnd(live) : null;
      const changes = { live_state: live, rounds_completed: roundsDone(state) };
      const saved = await debates.touch(debate._id, changes, session);
      if (line.next === 'over') await conclude(saved, requestId, session);
      return saved;
    });
    if (!done) return;
    await tellNext(done);
    if (line.next !== 'over') return;
    hurry(requestId);
    await announce(await debates.get(debate._id));
  }

  async function runStep(debate, requestId, signal) {
    await switches.fresh();
    // GROUP is the first to go quiet when money gets short (PRD 56.3).
    const hasVoice =
      debate.config.agent_voice && voices !== null && switches.voicesAreOn() && !(await spend.isSaving());
    const body = await bodyFor(debate, hasVoice);
    const base = { user_ref: refOf(debate.user_id), debate_id: debate._id };
    let number = debate.live_state.group.message_number;
    let call = null;
    let turn = null;
    let cut = false;
    const closeSound = async () => {
      if (turn?.audio_status !== 'pending') return;
      await audio.finish(debate, turn._id);
      await publish(debate._id, `${turn._id}:ready:voice`, 'turn.ready', { turn_id: turn._id });
      turn = null;
    };
    try {
      for await (const line of ai.stream({ path: PATH, contract: 'ndjson-group', requestId, signal, body })) {
        if (line.type === 'error') {
          throw new AppError(line.code, 'The answer stopped early.', { retryable: line.retryable });
        }
        if (line.type === 'stage') {
          await closeSound();
          if (cut) return; // Leaving the loop closes the connection, and Python stops asking.
          const speaking = await current(debate, number);
          if (!speaking) return;
          const now = await debates.touch(debate._id, { 'live_state.speaking': line.speaker });
          call = { key: `discussion:${crypto.randomUUID()}`, startedAt: performance.now() };
          await usage.start({ key: call.key, ...base, service: 'llm', purpose: 'discussion' });
          if (now) await tellNext(now);
        } else if (line.type === 'usage') {
          if (call) {
            const tokens = await spending.words(call.key, line.items, call.startedAt);
            await debates.spend(debate._id, tokens);
            call = null;
          } else if (turn) await spending.voice(`${turn._id}:tts:1`, line.items, { ...base, turn_id: turn._id });
        } else if (line.type === 'reply.done' || line.type === 'reply.skipped') {
          const saved = await save(debate, number, line.text ? line : { ...line, text: '' }, hasVoice);
          if (!saved) return; // Ended, paused or deleted while the message was on its way.
          number = line.state.message_number;
          ({ turn, cuts: cut } = saved);
          if (turn) await publish(debate._id, `${turn._id}:ready`, 'turn.ready', { turn_id: turn._id });
          if (cut && turn?.audio_status !== 'pending') return;
        } else if (line.type === 'audio' && turn) {
          await audio.keep(turn, line);
          const { index, duration_ms } = line;
          const data = { turn_id: turn._id, index, url: audio.url(turn, index), duration_ms };
          await publish(debate._id, `${turn._id}:audio:${index}`, 'audio.ready', data);
        } else if (line.type === 'audio.unavailable' && turn) {
          await turns.update(turn._id, { audio_status: 'unavailable' });
          turn = null;
        } else if (line.type === 'done') {
          await closeSound();
          if (!cut) await finish(debate, number, line, requestId);
          return;
        }
      }
      throw new AppError('LLM_FAILED', 'The answer stopped early.', { retryable: true });
    } finally {
      // Asked for and never answered: made on purpose or not, its price is not known.
      if (call) await usage.fail(call.key);
    }
  }

  return {
    /** One job (JOB-03). It goes on until nothing is left to do. @param {{id: string, requestId: string, signal: AbortSignal}} job */
    async run({ id, requestId, signal }) {
      for (let count = 0; count < MAX_STEPS; count += 1) {
        const debate = await debates.get(id);
        if (debate?.status !== 'active' || !debate.live_state?.step) return;
        if (group.isIdle(debate.live_state)) {
          const resting = await group.rest(debate, requestId);
          if (resting) await announce(resting);
          return;
        }
        await runStep(debate, requestId, signal);
      }
      logger.warn({ event: 'group.too_many_steps', debate_id: id, request_id: requestId });
    },
    /** No attempts are left. What was said is safe, and the person decides: again, or their own turn. @param {string} id @param {string} code */
    async fail(id, code) {
      const debate = await debates.get(id);
      const live = debate?.live_state;
      if (debate?.status !== 'active' || !live?.step || (await turns.hasFailed(id))) return;
      const turn = await inTransaction(db, async (session) => {
        const row = {
          participant: live.speaking ?? 'agent_a',
          input_type: 'generated',
          state: 'failed',
          failed_stage: 'llm',
          error_code: code,
          retryable: true,
          is_open: false,
          round: live.group.round,
        };
        const failed = await debates.addTurn(debate.user_id, id, row, session);
        await debates.touch(id, { 'live_state.speaking': null }, session);
        return failed;
      });
      if (turn) await publish(id, `${turn._id}:failed`, 'turn.failed', { turn_id: turn._id, code, retryable: true });
    },
  };
}
