import { AppError } from '../../platform/errors.js';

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
 * Sound to words for whatever was recorded: a turn or a repair. The same sound is never paid for twice (STT-05, JOB-04).
 * @param {{recordings: any, transcripts: any, usage: any, ai: any, refOf: (userId: any) => string}} dependencies
 */
export function createRecogniser({ recordings, transcripts, usage, ai, refOf }) {
  /**
   * @param {{id: string, userId: any, recordingId: string, run: number}} spoken @param {any} debate
   * @param {{seconds: number, bytes: number}} allowed @param {{requestId: string, signal: AbortSignal, live: boolean}} job
   */
  return async function recognise({ id, userId, recordingId, run }, debate, allowed, { requestId, signal, live }) {
    const recording = await recordings.get(recordingId);
    if (!recording || recording.status !== 'ready') throw new AppError('NOT_FOUND', 'The recording is gone.');
    const known = await transcripts.sameSound(userId, recording.checksum);
    if (known) return Object.fromEntries([...COPIED, ...SOURCE].map((field) => [field, known[field]]));
    const key = `${id}:stt:${run}`;
    await usage.start({
      key,
      user_ref: refOf(userId),
      debate_id: debate._id,
      turn_id: id,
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
          turn_id: id,
          user_ref: refOf(userId),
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
  };
}
