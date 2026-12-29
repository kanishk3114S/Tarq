import { describe, expect, test } from 'vitest';
import rubrics from '../../../config/rubrics.json';
import { levelIndex, scoreFor } from '../src/components/scoring/levels.js';
import { EXAMPLE_LEVELS, EXAMPLE_SCORE, STRONG_SEGMENT, WEAK_SEGMENTS } from '../src/features/landing/example-data.js';
import app from '../src/messages/app.en.json';
import insights from '../src/messages/insights.en.json';
import room from '../src/messages/room.en.json';
import messages from '../src/messages/en.json';

const strings = (value, path = '') =>
  typeof value === 'string'
    ? [[path, value]]
    : Object.entries(value).flatMap(([key, next]) => strings(next, `${path}.${key}`));
const all = [
  ...strings(messages),
  ...strings(app, '.app'),
  ...strings(room, '.room'),
  ...strings(insights, '.insights'),
];

describe('interface copy', () => {
  test.each([
    ['the banned phrase', /ai[- ]powered/i],
    [
      'marketing words',
      /\b(seamless|effortless|unlock|supercharge|revolutioni[sz]e|cutting[- ]edge|next[- ]gen|elevate|game[- ]chang)/i,
    ],
    ['invented proof', /\b(trusted by|loved by|thousands of|\d+[,\d]*\+? (users|debaters|students)|award)/i],
    ['long dashes', /[\u2014\u2013]/],
    ['placeholder text', /lorem|todo|tbd/i],
    ['emoji', /\p{Extended_Pictographic}/u],
  ])('has no %s', (_name, pattern) => {
    expect(all.filter(([, text]) => pattern.test(text))).toEqual([]);
  });
  test('page titles are different and descriptions fit a search result', () => {
    const pages = Object.values(messages.meta);
    expect(new Set(pages.map(({ title }) => title)).size).toBe(pages.length);
    for (const { description } of pages) expect(description.length).toBeLessThanOrEqual(160);
  });
});

describe('the example report', () => {
  test('its score follows from its levels and the published weights', () => {
    const total = rubrics.modes.solo.reduce((sum, { key, weight }) => {
      const [level, placement] = EXAMPLE_LEVELS[key];
      return sum + (scoreFor(level, placement) * weight) / 100;
    }, 0);
    expect(Math.round(total)).toBe(EXAMPLE_SCORE);
    expect(messages.common.levels[levelIndex(EXAMPLE_SCORE)]).toBe('Adequate');
  });
  test.each(['en', 'hinglish'])('the %s version has every quoted line, in order', (language) => {
    const { segments, suggestions } = messages.landing.sample.content[language];
    for (const index of [STRONG_SEGMENT, ...WEAK_SEGMENTS]) expect(segments[index].text.length).toBeGreaterThan(20);
    expect(suggestions).toHaveLength(WEAK_SEGMENTS.length);
    expect(segments.map(({ seconds }) => seconds)).toEqual(
      segments.map(({ seconds }) => seconds).toSorted((a, b) => a - b),
    );
    // A report needs 90 spoken words (PRD 20), so the example must have them too.
    expect(
      segments
        .map(({ text }) => text)
        .join(' ')
        .split(/\s+/).length,
    ).toBeGreaterThanOrEqual(90);
  });
});
