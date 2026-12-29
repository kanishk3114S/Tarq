import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { changeRatio, wordsOf } from '../../platform/words.js';

const EDITABLE = ['active', 'paused', 'abandoned'];
const textOf = (segments) =>
  segments
    .map(({ text }) => text.trim())
    .filter(Boolean)
    .join(' ');

/**
 * What was heard, and what the person says they said (SOLO-05, SOLO-06).
 * @param {{db: any, transcripts: ReturnType<typeof import('./repository.js').createTranscriptRepository>, debates: any, turns: any, recordings: any, own: (userId: any, id: string) => Promise<any>, limits: any}} dependencies
 */
export function createTranscripts({ db, transcripts, debates, turns, recordings, own, limits }) {
  const { edited_ratio_max: limit } = limits.scoring;
  const { stt_confidence_min: sure } = limits.evaluation;

  async function current(userId, id) {
    const debate = await own(userId, id);
    const turn = await turns.newestSpeech(debate._id);
    const transcript = turn && (await transcripts.ofTurn(turn._id));
    if (!transcript) throw new AppError('NOT_FOUND', 'There is no transcript here yet.');
    return { debate, turn, transcript };
  }
  async function present({ debate, turn, transcript: row }) {
    const sound = (await recordings.list(debate.user_id, debate._id)).filter((item) => item.turn_id === turn._id);
    const heard = sound.find(({ kind }) => kind === 'user_playback') ?? sound[0];
    const pick = ({ id, start_ms, end_ms, text, confidence }) => ({ id, start_ms, end_ms, text, confidence });
    return {
      turn_id: turn._id,
      language: row.detected_language,
      confidence: row.confidence,
      is_verbatim: row.is_verbatim,
      original_text: row.original_text,
      original_segments: row.original_segments.map(pick),
      corrected_text: row.corrected_text,
      corrected_segments: row.corrected_segments?.map(pick) ?? null,
      words: row.words?.map(({ text, start_ms, end_ms }) => ({ text, start_ms, end_ms })) ?? null,
      change_ratio: row.change_ratio,
      change_limit: limit,
      counts_in_progress: row.change_ratio <= limit,
      needs_check: row.confidence !== null && row.confidence < sure,
      editable: debate.mode === 'solo' && EDITABLE.includes(debate.status),
      recording_id: heard?.id ?? null,
      duration_ms: row.duration_ms,
    };
  }

  return {
    /** @param {any} userId @param {string} id */
    get: async (userId, id) => present(await current(userId, id)),
    /** @param {any} userId @param {string} id @param {{segments?: {id: string, text: string}[], reset?: true}} body */
    async correct(userId, id, { segments, reset }) {
      const found = await current(userId, id);
      const { debate, turn, transcript } = found;
      if (debate.mode !== 'solo' || !EDITABLE.includes(debate.status)) {
        throw new AppError('DEBATE_STATE_CONFLICT', 'The words can only be corrected before the report is made.');
      }
      let changes = { corrected_text: null, corrected_segments: null, change_ratio: 0 };
      if (!reset) {
        const written = new Map(segments?.map((item) => [item.id, item.text]));
        const known = new Set(transcript.original_segments.map((item) => item.id));
        if (Array.from(written.keys()).some((item) => !known.has(item))) {
          throw new AppError('VALIDATION_ERROR', 'That part of the transcript does not exist.', {
            details: [{ field: 'segments', issue: 'unknown' }],
          });
        }
        const before = transcript.corrected_segments ?? transcript.original_segments;
        const after = before.map((item) => ({ ...item, text: written.get(item.id) ?? item.text }));
        const text = textOf(after);
        const ratio = changeRatio(transcript.original_text, text);
        if (text !== transcript.original_text)
          changes = { corrected_text: text, corrected_segments: after, change_ratio: ratio };
      }
      const content = changes.corrected_text ?? transcript.original_text;
      const saved = await inTransaction(db, async (session) => {
        const row = await transcripts.correct(transcript._id, changes, session);
        await turns.update(turn._id, { content }, session);
        const enough = wordsOf(content).length >= limits.scoring.min_words;
        await debates.touch(debate._id, { enough_words: enough }, session);
        return row;
      });
      return present({ ...found, transcript: saved });
    },
  };
}
