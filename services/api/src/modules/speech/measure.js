import { fillersIn } from './fillers.js';
import { tokensOf } from './tokens.js';

const LONG_PAUSE_MS = 2000;
const REPEAT_WITHIN_MS = 30_000;
const PHRASE = 3;
const MOST_PHRASES = 5;
const MOST_PLACES = 30;
const AROUND = 4;
/** Under ten seconds or twenty words a speed says nothing. */
const LEAST_MS = 10_000;
const LEAST_WORDS = 20;
/** Your own range needs a few debates to stand on. */
const RANGE_NEEDS = 5;

const gapsOf = (parts) =>
  parts
    .slice(1)
    .map((part, index) => part.start_ms - parts[index].end_ms)
    .filter((gap) => gap > LONG_PAUSE_MS);
const sum = (values) => values.reduce((total, value) => total + value, 0);

/** Speech without long pauses. @param {any} transcript */
function timeOf({ original_segments: segments, words, duration_ms: length }) {
  const parts = words?.length ? words : segments.filter(({ text }) => text);
  if (!parts.length) return { speaking_ms: 0, pauses: null };
  const span = parts.at(-1).end_ms - parts[0].start_ms;
  const gaps = gapsOf(parts);
  const speaking = Math.max(0, (span > 0 ? span : length) - sum(gaps));
  // Only the time of each word shows a pause. Without it nobody knows, and that is not the same as none.
  return { speaking_ms: speaking, pauses: words?.length ? gaps : null };
}

const place = (tokens, turnId, from, length) => ({
  turn_id: turnId,
  segment_id: tokens[from].segment,
  at_ms: tokens[from].at_ms,
  before: tokens
    .slice(Math.max(0, from - AROUND), from)
    .map(({ raw }) => raw)
    .join(' '),
  words: tokens
    .slice(from, from + length)
    .map(({ raw }) => raw)
    .join(' '),
  after: tokens
    .slice(from + length, from + length + AROUND)
    .map(({ raw }) => raw)
    .join(' '),
});

/** The same three words again within 30 seconds. A longer phrase is named once and not in pieces. @param {ReturnType<typeof tokensOf>} tokens */
export function repeatsIn(tokens) {
  const places = new Map();
  for (let at = 0; at + PHRASE <= tokens.length; at += 1) {
    const part = tokens.slice(at, at + PHRASE);
    if (part.slice(0, -1).some(({ end }) => end) || part.some(({ at_ms: time }) => time === null)) continue;
    const phrase = part.map(({ word }) => word).join(' ');
    const before = places.get(phrase) ?? [];
    if (before.length && at < before.at(-1).at + PHRASE) continue;
    places.set(phrase, [...before, { at, ms: part[0].at_ms }]);
  }
  const found = [];
  for (const [phrase, all] of places) {
    const near = all.filter(
      ({ ms }, i) =>
        (i > 0 && ms - all[i - 1].ms <= REPEAT_WITHIN_MS) ||
        (i + 1 < all.length && all[i + 1].ms - ms <= REPEAT_WITHIN_MS),
    );
    if (near.length < 2) continue;
    const previous = found.at(-1);
    const joins = previous && previous.last + 1 === near[0].at && previous.count === near.length;
    if (joins) {
      previous.words.push(phrase.split(' ').at(-1));
      previous.last = near[0].at;
    } else found.push({ words: phrase.split(' '), count: near.length, last: near[0].at });
  }
  return (
    found
      // "It is a" comes back in every speech.
      .filter(({ words }) => words.length > PHRASE || words.some((word) => word.length >= 4))
      .map(({ words, count }) => ({ phrase: words.join(' '), count }))
      .sort((a, b) => b.count - a.count || b.phrase.length - a.phrase.length)
      .slice(0, MOST_PHRASES)
  );
}

const perMinute = (count, ms) => Number((count / (ms / 60_000)).toFixed(1));

/** Everything one person said in one debate (PRD 22.2). @param {any[]} transcripts In the order they were spoken. */
export function measure(transcripts) {
  const parts = transcripts.map((transcript) => ({
    transcript,
    tokens: tokensOf(transcript),
    ...timeOf(transcript),
  }));
  const speaking = sum(parts.map(({ speaking_ms: ms }) => ms));
  const words = sum(parts.map(({ tokens }) => tokens.length));
  const enough = speaking >= LEAST_MS && words >= LEAST_WORDS;
  // SPEECH-01: some transcripts leave these words out. "None" would then be a lie.
  const verbatim = transcripts.every(({ is_verbatim: every }) => every);
  const places = verbatim
    ? parts.flatMap(({ transcript, tokens }) =>
        fillersIn(tokens).map(({ filler, index, length }) => ({
          filler,
          ...place(tokens, transcript.turn_id, index, length),
        })),
      )
    : [];
  const kinds = Map.groupBy(places, ({ filler }) => filler);
  const timed = parts.every(({ pauses }) => pauses !== null);
  const pauses = parts.flatMap(({ pauses: gaps }) => gaps ?? []);
  return {
    words,
    speaking_ms: Math.round(speaking),
    pace: enough ? Math.round(perMinute(words, speaking)) : null,
    fillers: verbatim
      ? {
          count: places.length,
          per_minute: enough ? perMinute(places.length, speaking) : null,
          kinds: Array.from(kinds, ([filler, all]) => ({ filler, count: all.length })).sort(
            (a, b) => b.count - a.count || a.filler.localeCompare(b.filler),
          ),
          places: places.slice(0, MOST_PLACES),
        }
      : null,
    pauses: timed ? { count: pauses.length, longest_ms: pauses.length ? Math.round(Math.max(...pauses)) : null } : null,
    repeats: parts
      .flatMap(({ tokens }) => repeatsIn(tokens))
      .sort((a, b) => b.count - a.count)
      .slice(0, MOST_PHRASES),
  };
}

const between = (sorted, part) => {
  const at = (sorted.length - 1) * part;
  const low = Math.floor(at);
  return sorted[low] + (sorted[Math.ceil(at)] - sorted[low]) * (at - low);
};
/** The middle half of somebody's own speeds. Nobody else's numbers are in it. @param {(number | null)[]} paces */
export function comfortableRange(paces) {
  const known = paces.filter((pace) => pace !== null).sort((a, b) => a - b);
  if (known.length < RANGE_NEEDS) return null;
  return { low: Math.round(between(known, 0.25)), high: Math.round(between(known, 0.75)) };
}
export const RANGE_NEEDED = RANGE_NEEDS;
