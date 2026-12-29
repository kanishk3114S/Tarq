import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { inTransaction } from '../../platform/db.js';
import { turnLimits } from './rules.js';

const PATH = '/internal/v1/transcribe';
const LONG_MS = 280_000;
/** Two providers, two tries each of 12 s, plus loading the sound (PRD 39). */
const LIVE_MS = 55_000;
const SAID = {
  NO_SPEECH_DETECTED: "We couldn't hear any words.",
  UNSUPPORTED_AUDIO: "We couldn't open that recording.",
};
const COPIED = ['original_text', 'original_segments', 'words', 'confidence', 'detected_language', 'duration_ms'];
const SOURCE = ['provider', 'model', 'mode', 'is_verbatim', 'checksum'];
const STOP = new Set([
  'the',
  'and',
  'that',
  'this',
  'with',
  'should',
  'would',
  'more',
  'than',
  'from',
  'have',
  'their',
]);

/** STT-02: names and terms of the topic. @param {string} text */
const keywords = (text) =>
  [
    ...new Set(text.split(/[^\p{L}\p{N}\p{M}'-]+/u).filter((word) => word.length > 3 && !STOP.has(word.toLowerCase()))),
  ].slice(0, 30);

/** Sure of every part or of none. Weighted by length. @param {{confidence: number | null, start_ms: number, end_ms: number}[]} segments */
export function overallConfidence(segments) {
  if (!segments.length || segments.some(({ confidence }) => confidence === null)) return null;
  const weights = segments.map(({ start_ms: from, end_ms: to }) => Math.max(1, to - from));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return Number((segments.reduce((sum, { confidence }, i) => sum + confidence * weights[i], 0) / total).toFixed(4));
}

/**
 * Sound to words, for every mode (PRD 49). What is saved is never paid for again (TURN-03, STT-05, JOB-04).
 * @param {any} dependencies `modes[mode].words` continues once the words are saved.
 */
export function createListener({
  db,
  debates,
  turns,
  transcripts,
  recordings,
  usage,
  ai,
  events,
  refOf,
  modes,
  limits,
  hurry,
  logger,
}) {
  async function recognise(debate, turn, requestId, signal) {
    const recording = await recordings.get(turn.recording_id);
    if (!recording || recording.status !== 'ready') throw new AppError('NOT_FOUND', 'The recording is gone.');
    const known = await transcripts.sameSound(turn.user_id, recording.checksum);
    if (known) return Object.fromEntries([...COPIED, ...SOURCE].map((field) => [field, known[field]]));
    const allowed = turnLimits(debate, limits, turn.is_closing);
    const key = `${turn._id}:stt:${turn.attempt}`;
    const live = debate.mode !== 'solo';
    await usage.start({
      key,
      user_ref: refOf(turn.user_id),
      debate_id: debate._id,
      turn_id: turn._id,
      service: 'stt',
      purpose: 'transcript',
    });
    let answer;
    try {
      answer = await ai.ask({
        path: PATH,
        contract: 'transcribe-result',
        requestId,
        signal,
        firstByteMs: live ? LIVE_MS : LONG_MS,
        body: {
          turn_id: turn._id,
          user_ref: refOf(turn.user_id),
          audio_url: await recordings.sourceUrl(recording),
          mime_type: recording.mime_type,
          checksum: recording.checksum,
          max_seconds: allowed.seconds,
          max_bytes: allowed.bytes,
          language: debate.language,
          // STT-03: Roman letters are the default, and there is no setting for the other one yet.
          roman: true,
          keywords: keywords(`${debate.topic.title} ${debate.topic.proposition}`),
          live,
        },
      });
    } catch (error) {
      await usage.fail(key);
      throw error;
    }
    const { status, code, retryable, transcript, usage: used } = answer;
    if (used) {
      const { provider, model, seconds, calls, cost_usd, latency_ms } = used;
      await usage.succeed(key, { provider, model, units: { seconds }, calls, cost_usd, latency_ms });
    }
    if (status !== 'ok') {
      if (!used) await usage.fail(key);
      throw new AppError(code, SAID[code] ?? 'We could not turn that into words.', { retryable });
    }
    return {
      original_text: transcript.text,
      original_segments: transcript.segments,
      words: transcript.words,
      confidence: overallConfidence(transcript.segments),
      detected_language: transcript.language,
      duration_ms: transcript.audio_duration_ms,
      provider: transcript.provider,
      model: transcript.model,
      mode: transcript.mode,
      is_verbatim: transcript.is_verbatim,
      checksum: recording.checksum,
    };
  }

  const publish = (turn, key, event, data) =>
    events.publishOnce(turn.debate_id, `${turn._id}:${turn.attempt}:${key}`, event, data);

  /** @param {any} turn @param {{code: string, retryable: boolean}} error */
  async function close(turn, { code, retryable }) {
    const changes = { state: 'failed', failed_stage: 'stt', error_code: code, retryable, is_open: false };
    const failed = await turns.advance(turn._id, ['transcribing'], changes);
    if (!failed) return;
    await publish(turn, 'failed', 'turn.failed', { turn_id: turn._id, code, retryable });
    logger.info({ event: 'turn.failed', turn_id: turn._id, stage: 'stt', code });
  }

  return {
    /** One job (JOB-03). @param {{id: string, requestId: string, signal: AbortSignal}} job */
    async run({ id, requestId, signal }) {
      const turn = await turns.get(id);
      if (!turn || turn.state !== 'transcribing') return;
      const debate = await debates.get(turn.debate_id);
      if (!debate) return;
      await publish(turn, 'transcribing', 'turn.stage', {
        turn_id: id,
        stage: 'transcribing',
        started_at: new Date().toISOString(),
      });
      let words;
      try {
        words = (await transcripts.ofTurn(id)) ?? (await recognise(debate, turn, requestId, signal));
      } catch (error) {
        // Nothing gets better by trying again, so nobody waits for that.
        if (!(error instanceof AppError) || error.retryable || signal.aborted) throw error;
        await close(turn, error);
        return;
      }
      await inTransaction(db, async (session) => {
        const current = await debates.get(debate._id);
        const transcriptId = words._id ?? newResourceId('trs');
        const changes = { content: words.original_text, transcript_id: transcriptId, state: 'analyzing' };
        const next = await turns.advance(id, ['transcribing'], changes, session);
        if (!next || !current) return;
        if (!words._id) {
          const owner = { _id: transcriptId, debate_id: debate._id, turn_id: id, user_id: turn.user_id };
          await transcripts.create({ ...words, ...owner }, session);
        }
        const speaking = current.user_speaking_ms + words.duration_ms;
        const touched = await debates.touch(debate._id, { user_speaking_ms: speaking }, session);
        await modes[debate.mode].words(touched, next, requestId, session);
      });
      hurry(requestId);
      const { original_text: text, confidence } = words;
      await publish(turn, 'transcript', 'turn.transcript', { turn_id: id, text, confidence });
      if (debate.mode === 'solo') await publish(turn, 'ready', 'turn.ready', { turn_id: id });
    },
    /** No attempts are left. The recording stays, so it can be tried again. @param {string} id @param {string} code */
    async fail(id, code) {
      const turn = await turns.get(id);
      if (turn) await close(turn, { code, retryable: true });
    },
  };
}
