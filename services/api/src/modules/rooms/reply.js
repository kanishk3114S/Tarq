import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { EMPTY_LEDGER } from './duo.js';

const RECENT = 6;
/** Whole reply, one repeat of a short one, and the last sentences of sound (PRD 39). */
const FIRST_BYTE_MS = 20_000;

/**
 * The opponent's answer (PRD 37, 43.3): one model call, saved before it is shown, and never paid for twice.
 * @param {any} dependencies
 */
export function createReplies({ db, debates, turns, duo, usage, ai, events, audio, refOf, logger }) {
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
      voice: voice ? { id: voice, speed } : null,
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

  async function record(key, turn, items, startedAt) {
    const llm = items.filter(({ service }) => service === 'llm');
    const units = (unit, rows) => rows.filter((row) => row.unit === unit).reduce((sum, row) => sum + row.units, 0);
    const cost = (rows) => {
      const known = rows.map(({ cost_usd }) => cost_usd).filter((value) => typeof value === 'number');
      return known.length ? known.reduce((sum, value) => sum + value, 0) : null;
    };
    const pick = ({ provider = null, model = null } = {}) => ({ provider, model });
    await usage.succeed(key, {
      ...pick(llm[0]),
      units: { input_tokens: units('input_tokens', llm), output_tokens: units('output_tokens', llm) },
      calls: Math.max(0, ...llm.map(({ calls = 0 }) => calls)),
      cost_usd: cost(llm),
      latency_ms: Math.round(performance.now() - startedAt),
    });
    const tts = items.filter(({ service }) => service === 'tts');
    if (!tts.length) return;
    const speech = `${turn._id}:tts:${turn.attempt}`;
    await usage.start({
      key: speech,
      user_ref: refOf(turn.user_id),
      debate_id: turn.debate_id,
      turn_id: turn._id,
      service: 'tts',
      purpose: 'voice',
    });
    await usage.succeed(speech, {
      ...pick(tts[0]),
      units: { characters: units('characters', tts) },
      calls: tts.length,
      cost_usd: cost(tts),
    });
  }

  /** The words are final. @returns {Promise<any>} */
  const finish = (turn, line) =>
    inTransaction(db, async (session) => {
      const debate = await debates.get(turn.debate_id);
      const changes = {
        content: line.text,
        move: line.move,
        state: 'ready',
        safety_flags: line.safety ? [line.safety] : [],
      };
      const saved = await turns.advance(turn._id, ['generating_response'], changes, session);
      if (saved && debate) await duo.answered(debate, saved, line, session);
      return saved;
    });

  async function answer(debate, turn, requestId, signal) {
    const key = `${turn._id}:llm:${turn.attempt}`;
    const base = { user_ref: refOf(turn.user_id), debate_id: debate._id, turn_id: turn._id };
    const { path, body } = await bodyFor(debate, turn);
    const startedAt = performance.now();
    await usage.start({ key, ...base, service: 'llm', purpose: 'opponent' });
    let text = '';
    let done = null;
    try {
      const lines = ai.stream({ path, body, contract: 'ndjson-duo', requestId, signal, firstByteMs: FIRST_BYTE_MS });
      for await (const line of lines) {
        if (line.type === 'error')
          throw new AppError(line.code, 'The answer stopped early.', { retryable: line.retryable });
        if (line.type === 'usage') await record(key, turn, line.items, startedAt);
        else if (line.type === 'reply.sentence') {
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
          if (!done) return; // Ended or deleted while the answer was on its way.
          await ready(turn);
        } else if (line.type === 'audio') {
          await audio.keep(turn, line);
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
