import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { EMPTY_LEDGER } from './duo.js';

const RECENT = 6;
/** After this the ai service has given up by itself and said why. */
const MARGIN_MS = 3000;
/** The `turn` job ends after 60 seconds. */
const LONGEST_WAIT_MS = 55_000;

/**
 * How long the first words may take. Longer than the model's own limit, or a full free plan would look like a broken
 * service: the breaker would open for everybody and the person would never hear that trying again helps.
 * @param {{timeout_ms: number, retries: number}} slot
 */
export const firstWordsMs = ({ timeout_ms: each, retries }) =>
  Math.min(LONGEST_WAIT_MS, each * (1 + retries) + MARGIN_MS);

/**
 * The opponent's answer (PRD 37, 43.3): one model call, saved before it is shown, and never paid for twice.
 * @param {any} dependencies
 */
export function createReplies(dependencies) {
  const { db, debates, turns, duo, usage, spending, ai, events, audio, refOf, logger, slot } = dependencies;
  const { switches, spend, metrics } = dependencies;
  const firstByteMs = firstWordsMs(slot);
  const publish = (turn, key, event, data) =>
    events.publishOnce(turn.debate_id, `${turn._id}:${turn.attempt}:${key}`, event, data);
  const ready = (turn, part = 'text') => publish(turn, `ready:${part}`, 'turn.ready', { turn_id: turn._id });

  async function bodyFor(debate, turn) {
    const { voice, speed, personality, rounds } = debate.config;
    const shared = {
      debate_id: debate._id,
      user_ref: refOf(debate.user_id),
      turn_id: turn._id,
      language: debate.language,
      roman: true,
      title: debate.topic.title,
      proposition: debate.topic.proposition,
      user_side: debate.user_position,
      careful: debate.topic.sensitivity === 'careful',
      difficulty: debate.difficulty,
      personality,
      rounds,
      evidence_pack: debate.topic.evidence_pack.slice(0, 10),
      voice: voice && switches.voicesAreOn() ? { id: voice, speed } : null,
    };
    if (turn.round === 0) return { path: '/internal/v1/duo/open', body: shared };
    const spoken = await turns.spoken(debate._id);
    const said = spoken.find(({ _id: id }) => id === turn.reply_to_turn_id);
    const recent = spoken
      .filter(({ sequence_number: at }) => at < said.sequence_number)
      .slice(-RECENT)
      .map(({ participant, round, content }) => ({ participant, round: round ?? 0, text: content }));
    const { ledger, off_topic_streak: streak } = debate.live_state;
    return {
      path: '/internal/v1/duo/turn',
      body: {
        ...shared,
        round: turn.round,
        user_text: said.content,
        recent_turns: recent,
        ledger: ledger ?? EMPTY_LEDGER,
        off_topic_streak: streak,
      },
    };
  }

  /** The words are final. @returns {Promise<any>} */
  async function finish(turn, line) {
    const isFull = await spend.debateIsFull(turn.debate_id);
    return inTransaction(db, async (session) => {
      const debate = await debates.get(turn.debate_id);
      const changes = {
        content: line.text,
        move: line.move,
        state: 'ready',
        safety_flags: line.safety ? [line.safety] : [],
      };
      const saved = await turns.advance(turn._id, ['generating_response'], changes, session);
      if (saved && debate) await duo.answered(debate, saved, { ...line, is_full: isFull }, session);
      return saved;
    });
  }

  async function answer(debate, turn, requestId, signal) {
    const key = `${turn._id}:llm:${turn.attempt}`;
    const base = { user_ref: refOf(turn.user_id), debate_id: debate._id, turn_id: turn._id };
    await switches.fresh();
    const { path, body } = await bodyFor(debate, turn);
    const startedAt = performance.now();
    await usage.start({ key, ...base, service: 'llm', purpose: 'opponent' });
    const timings = { waited_ms: Math.max(0, Date.now() - turn.created_at.getTime()) };
    const lap = (stage) => (timings[`${stage}_ms`] ??= Math.round(performance.now() - startedAt));
    let text = '';
    let done = null;
    try {
      const lines = ai.stream({ path, body, contract: 'ndjson-duo', requestId, signal, firstByteMs });
      for await (const line of lines) {
        if (line.type === 'error')
          throw new AppError(line.code, 'The answer stopped early.', { retryable: line.retryable });
        if (line.type === 'usage') {
          await spending.words(key, line.items, startedAt);
          await spending.voice(`${turn._id}:tts:${turn.attempt}`, line.items, base);
        } else if (line.type === 'reply.sentence') {
          lap('first_words');
          text = text ? `${text} ${line.text}` : line.text;
          await turns.update(turn._id, { content: text }); // FLOW-01: saved first,
          //                                                   published second.
          await publish(turn, `delta:${line.index}`, 'reply.delta', {
            turn_id: turn._id,
            index: line.index,
            text: line.text,
          });
        } else if (line.type === 'reply.replace') {
          text = line.text;
          await turns.update(turn._id, { content: text });
          await publish(turn, `replace:${text.length}`, 'reply.replace', { turn_id: turn._id, text });
        } else if (line.type === 'reply.done') {
          done = await finish(turn, line);
          lap('words');
          if (!done) return; // Ended or deleted while the answer was on its way.
          await ready(turn);
        } else if (line.type === 'audio') {
          await audio.keep(turn, line);
          lap('first_sound');
          const { index, duration_ms } = line;
          await publish(turn, `audio:${index}`, 'audio.ready', {
            turn_id: turn._id,
            index,
            url: audio.url(turn, index),
            duration_ms,
          });
        } else if (line.type === 'audio.unavailable') await turns.update(turn._id, { audio_status: 'unavailable' });
      }
    } catch (error) {
      if (!done) {
        await usage.fail(key);
        throw error;
      }
      // TURN-04: the words are there. Sound that is missing is no reason to lose them.
      logger.warn({ event: 'turn.voice_lost', turn_id: turn._id, request_id: requestId, err: error });
    }
    await turns.update(turn._id, { stage_timings: timings });
    for (const [stage, ms] of Object.entries(timings)) metrics.time('turn_stage', { stage: stage.slice(0, -3) }, ms);
    if (!done) throw new AppError('LLM_FAILED', 'The answer stopped early.', { retryable: true });
    if (!debate.config.voice) return;
    await audio.finish(debate, turn._id);
    await ready(turn, 'voice');
  }

  return {
    /** One job (JOB-03). @param {{id: string, requestId: string, signal: AbortSignal}} job */
    async run({ id, requestId, signal }) {
      const turn = await turns.get(id);
      if (!turn) return;
      if (turn.state === 'ready') {
        // It crashed after the answer was saved: the words stay, the sound is given up, nothing is bought again.
        if (turn.audio_status === 'pending')
          await turns.update(id, { audio_status: turn.audio.length ? 'ready' : 'unavailable' });
        await ready(turn);
        return;
      }
      if (turn.state !== 'generating_response') return;
      const debate = await debates.get(turn.debate_id);
      if (!debate || !['active', 'paused'].includes(debate.status)) {
        await turns.advance(id, ['generating_response'], { state: 'cancelled' });
        return;
      }
      const startedAt = new Date().toISOString();
      await publish(turn, 'stage', 'turn.stage', { turn_id: id, stage: 'generating_response', started_at: startedAt });
      if (turn.content) {
        await turns.update(id, { content: '', audio: [] });
        turn.attempt += 100; // Only for event names: what was shown before is taken back.
        await publish(turn, 'clear', 'reply.replace', { turn_id: id, text: '' });
      }
      await answer(debate, turn, requestId, signal);
    },
    /** No attempts are left (DUO-17). What the person said is safe. @param {string} id @param {string} code */
    async fail(id, code) {
      const failure = { state: 'failed', failed_stage: 'llm', error_code: code, retryable: true, content: '' };
      const turn = await turns.advance(id, ['generating_response'], failure);
      if (!turn) return;
      if (turn.reply_to_turn_id) await turns.update(turn.reply_to_turn_id, { state: 'completed', is_open: false });
      await publish(turn, 'failed', 'turn.failed', { turn_id: id, code, retryable: true });
    },
  };
}
