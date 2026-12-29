import { normalise } from '../../lib/words.js';

const SENTENCE = /[^.!?।\n]+[.!?।]*["'”’)]*/g;

/** @param {string} text */
const sentencesOf = (text) => (text.match(SENTENCE) ?? [text]).map((sentence) => sentence.trim()).filter(Boolean);

/**
 * Everything that was said, as lines a note can point at. Speech has the time of each line. In a live debate a turn has
 * the time since the start, and writing in SOLO has none.
 * @param {{debate: any, turns: any[], transcript: any}} said
 * @returns {{key: string, turn_id: string, participant: 'user' | 'opponent', text: string, seconds: number | null, end: number | null}[]}
 */
export function linesOf({ debate, turns, transcript }) {
  if (transcript) {
    const segments = transcript.corrected_segments ?? transcript.original_segments;
    return segments
      .filter(({ text }) => text)
      .map((segment) => ({
        key: `${transcript.turn_id}.${segment.id}`,
        turn_id: transcript.turn_id,
        participant: 'user',
        text: segment.text,
        seconds: segment.start_ms / 1000,
        end: segment.end_ms / 1000,
      }));
  }
  const start = new Date(debate.started_at).getTime();
  return turns
    .filter(({ content, state }) => content && state !== 'cancelled')
    .flatMap((turn) =>
      sentencesOf(turn.content).map((text, index) => ({
        key: `${turn.id}.${index}`,
        turn_id: turn.id,
        participant: turn.participant,
        text,
        seconds: debate.mode === 'solo' ? null : Math.max(0, (new Date(turn.created_at).getTime() - start) / 1000),
        end: null,
      })),
    );
}

/** The line a quote stands in: by its time when both have one, and by its words otherwise. */
export function lineOf(quote, lines, turnOf) {
  const turn = turnOf[quote.turn_id];
  const own = lines.filter((line) => line.participant === 'user' && (!turn || line.turn_id === turn));
  const wanted = normalise(quote.text).join(' ');
  const holds = ({ text }) => {
    const words = normalise(text).join(' ');
    return words.length > 0 && (words.includes(wanted) || wanted.includes(words));
  };
  const timed =
    quote.start_ms !== null &&
    own.find(({ seconds, end }) => end !== null && quote.start_ms < end * 1000 && quote.start_ms >= seconds * 1000 - 1);
  return timed || own.find(holds) || own[0] || null;
}

/**
 * Every note of a report that belongs to a line, in the order the report shows them.
 * @param {any} evaluation @param {ReturnType<typeof linesOf>} lines
 */
export function notesOf(evaluation, lines) {
  const { report } = evaluation;
  if (!report) return [];
  const turnOf = Object.fromEntries(evaluation.turns.map(({ label, turn_id: id }) => [label, id]));
  const all = [
    ...(report.strongest ? [{ kind: 'strong', of: 'strong', quote: report.strongest.quote }] : []),
    ...report.weakest.map(({ quote }) => ({ kind: 'weak', of: 'weak', quote })),
    ...report.needs_support.map(({ quote }) => ({ kind: 'weak', of: 'support', quote })),
    ...report.reasoning_slips.map(({ quote, type }) => ({ kind: 'weak', of: 'slip', quote, type })),
  ];
  return all.map((note, index) => ({ ...note, number: index + 1, line: lineOf(note.quote, lines, turnOf) }));
}
