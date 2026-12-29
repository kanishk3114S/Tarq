import { describe, expect, test } from 'vitest';
import { fillersIn } from '../src/modules/speech/fillers.js';
import { comfortableRange, measure, repeatsIn } from '../src/modules/speech/measure.js';
import { tokensOf } from '../src/modules/speech/tokens.js';

/** One word every `step` ms, with a segment per sentence. */
const spoken = (text, { step = 400, words = false, verbatim = true, gaps = {} } = {}) => {
  let at = 0;
  let index = 0;
  const timed = [];
  const original_segments = text.split(/(?<=[.!?।]) /).map((part, i) => {
    const start_ms = at;
    for (const word of part.split(' ')) {
      timed.push({ text: word, start_ms: at, end_ms: at + step });
      at += step + (gaps[index] ?? 0);
      index += 1;
    }
    return { id: `s${i + 1}`, start_ms, end_ms: at, text: part, confidence: null };
  });
  return {
    ...{ turn_id: `trn_${'1'.repeat(32)}`, original_segments, words: words ? timed : null },
    ...{ duration_ms: at, is_verbatim: verbatim },
  };
};
const fillers = (text) => fillersIn(tokensOf(spoken(text))).map(({ filler }) => filler);

describe('fillers, with rules (SPEECH-01)', () => {
  test.each([
    ['Um, schools should uh start later.', ['um', 'uh']],
    ['It was, like, two hours.', ['like']],
    ['I like like this idea.', []],
    ['It is like like nothing else.', ['like']],
    ['I like music, and people like, or even love, this city.', []],
    ['It looks like rain. It feels like home.', []],
    ['This is, you know, hard.', ['you know']],
    ['Do you know, sir, what you know about it?', []],
    ['You know that this is true.', []],
    ['It is basically over.', ['basically']],
    ['Matlab, yeh sahi nahi hai.', ['matlab']],
    ['Iska matlab yeh hai ki hum galat hain.', []],
    ['मतलब हम सही हैं। इसका मतलब साफ है।', ['matlab']],
    ['Toh, hum shuru karte hain. Agar baarish hui, toh ghar jao.', ['toh']],
    ['तो हम चलते हैं। अगर वह आए तो बताना।', ['toh']],
    ['Humans hum songs, and the order matters.', []],
  ])('%s', (text, expected) => expect(fillers(text)).toEqual(expected));

  test('not verbatim is "not available", which is never zero', () => {
    expect(measure([spoken('Um, this is, um, hard.', { verbatim: false })]).fillers).toBeNull();
    expect(measure([spoken('This is not hard.')]).fillers).toMatchObject({ count: 0, places: [] });
    const mixed = [spoken('Um, one.'), spoken('Um, two.', { verbatim: false })];
    expect(measure(mixed).fillers).toBeNull();
  });
  test('each one has its place', () => {
    const { fillers: found } = measure([spoken('Schools should start later. But um nobody agrees with that.')]);
    expect(found.places).toEqual([
      {
        ...{ filler: 'um', turn_id: `trn_${'1'.repeat(32)}`, segment_id: 's2', at_ms: 2000 },
        ...{ before: 'Schools should start later. But'.split(' ').slice(-4).join(' '), words: 'um' },
        after: 'nobody agrees with that.',
      },
    ]);
  });
});

describe('time', () => {
  const text = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ');
  test('pace leaves long pauses out, and short ones in', () => {
    // 60 words of 0.5 s each.
    expect(measure([spoken(text, { step: 500, words: true })])).toMatchObject({ pace: 120, speaking_ms: 30_000 });
    const paused = measure([spoken(text, { step: 500, words: true, gaps: { 10: 5000, 20: 2100, 30: 1500 } })]);
    expect(paused).toMatchObject({ speaking_ms: 31_500, pauses: { count: 2, longest_ms: 5000 } });
    expect(paused.pace).toBe(114);
  });
  test('without the time of each word nobody knows about pauses', () => {
    expect(measure([spoken(text, { step: 500 })])).toMatchObject({ pace: 120, pauses: null });
    expect(measure([spoken(text, { words: true })]).pauses).toEqual({ count: 0, longest_ms: null });
  });
  test('a few words have no pace, and silence has nothing', () => {
    expect(measure([spoken('Only four words here.')])).toMatchObject({ pace: null, words: 4 });
    const nothing = { ...spoken('x'), original_segments: [], words: null };
    expect(measure([nothing])).toMatchObject({ words: 0, speaking_ms: 0, pace: null, repeats: [] });
  });
  test('the range is the middle of five debates or more', () => {
    expect(comfortableRange([100, 120, 140, 160])).toBeNull();
    expect(comfortableRange([100, 120, 140, 160, null])).toBeNull();
    expect(comfortableRange([180, 100, 140, 120, 160])).toEqual({ low: 120, high: 160 });
  });
});

describe('repetition', () => {
  const repeats = (text, options) => repeatsIn(tokensOf(spoken(text, options)));
  test('a phrase again within 30 seconds, named once and whole', () => {
    const text = 'At the end of the day we lose. And at the end of the day they win.';
    expect(repeats(text)).toEqual([{ phrase: 'at the end of the day', count: 2 }]);
  });
  test('later than that, across sentences, or only small words is none', () => {
    const far = `Schools must change now. ${'and then more came '.repeat(1)}${Array.from({ length: 40 }, (_, i) => `x${i}y`).join(' ')}. Schools must change now.`;
    expect(repeats(far, { step: 1000 })).toEqual([]);
    expect(repeats('It is a cat. It is a dog.')).toEqual([]);
    expect(repeats('We need money. We need money.')).toEqual([{ phrase: 'we need money', count: 2 }]);
    expect(repeats('big Schools fail. They big. Schools fail. They.')).toEqual([]);
  });
});
