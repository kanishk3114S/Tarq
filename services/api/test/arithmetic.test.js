import { describe, expect, test } from 'vitest';
import { changeOf, levelScore, scoreProblems, skillScores } from '../src/modules/evaluations/arithmetic.js';
import { evaluationInput } from '../src/modules/evaluations/input.js';
import { currentValue, skillSummary } from '../src/modules/statistics/compute.js';
import { overallConfidence } from '../src/modules/turns/recognise.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { changeRatio, wordsOf } from '../src/platform/words.js';
import { notScored, scored } from './debate-ai.js';

const { rubrics, limits } = loadProductConfig();
const check = (result) => scoreProblems(result, rubrics.modes[result.mode]);
const change = (result, index, fields) => ({
  ...result,
  criteria: result.criteria.map((row, i) => (i === index ? { ...row, ...fields } : row)),
});

describe('the second calculation of every score (D-05, SCORE-02, SCORE-04)', () => {
  test('levels become 0 to 96', () => {
    expect([levelScore(0, 'high'), levelScore(1, 'low'), levelScore(5, 'high')]).toEqual([0, 4, 96]);
  });
  test('right numbers pass in every mode and at every level', () => {
    for (const mode of ['solo', 'duo', 'group'])
      for (const level of [2, 3, 4, 5]) expect(check(scored(mode, level))).toEqual([]);
    expect(check(notScored('solo', 'too_short'))).toEqual([]);
  });
  test('wrong ones do not', () => {
    const right = scored('solo');
    expect(check({ ...right, overall: 51 })).toContain('wrong overall score');
    expect(check(change(right, 0, { score: 56 }))).toContain('logic: wrong score');
    expect(check(change(right, 0, { weight: 40 }))).toEqual(['criteria or weights are not those of the rubric']);
    expect(check(change(right, 0, { quotes: [] }))).toContain('logic: no quote');
    expect(check({ ...right, labels: ['low_confidence'] })).toContain('counts in trends against its labels');
    expect(check({ ...notScored('solo', 'too_short'), overall: 40 })).toHaveLength(1);
  });
  test('a speech off the topic cannot do well', () => {
    const at = rubrics.modes.solo.findIndex(({ skill }) => skill === 'relevance');
    const off = change(scored('solo', 4), at, { level: 1, score: 10, level_name: 'Very weak' });
    expect(check(off)).toEqual(expect.arrayContaining(['wrong overall score', 'wrong cap']));
    expect(check({ ...off, overall: 35, level_name: 'Weak', labels: ['relevance_capped'] })).toEqual([]);
  });
  test('two criteria for one skill count as their mean', () => {
    const rows = [
      { skill: 'counterargument', score: 50 },
      { skill: 'counterargument', score: 71 },
      { skill: 'logic', score: null },
    ];
    expect(skillScores(rows)).toEqual([{ skill: 'counterargument', score: 61 }]);
  });
  test('the noise band (TRUST-02)', () => {
    expect([changeOf(50, 54, 4), changeOf(50, 55, 4), changeOf(50, 45, 4)]).toEqual(['same', 'up', 'down']);
  });
});

describe('skills (SKILL-01 to SKILL-03)', () => {
  const rows = (...values) => values.map((score) => ({ score, evaluator_version: 'r1.j1.w1.s1.m' }));
  const summary = (skills) => skillSummary(skills, limits.scoring, 4);
  test('the newest counts most, and three are needed', () => {
    expect(currentValue([80, 40, 40], 0.85)).toBe(56);
    const { skills } = summary({ logic: rows(80, 40, 40), clarity: rows(50, 50) });
    expect(skills[0]).toMatchObject({ skill: 'logic', value: 56, needed: 0 });
    expect(skills.find(({ skill }) => skill === 'clarity')).toMatchObject({ value: null, needed: 1 });
  });
  test('a strongest and a weakest only with four skills and a real gap', () => {
    const three = { logic: rows(80, 80, 80), clarity: rows(40, 40, 40), evidence: rows(50, 50, 50) };
    expect(summary(three)).toMatchObject({ strongest: null, weakest: null });
    expect(summary({ ...three, relevance: rows(60, 60, 60) })).toMatchObject({
      strongest: 'logic',
      weakest: 'clarity',
    });
    const flat = Object.fromEntries(
      ['logic', 'clarity', 'evidence', 'relevance'].map((key) => [key, rows(50, 50, 52)]),
    );
    expect(summary(flat).strongest).toBeNull();
  });
});

describe('words', () => {
  test('are counted in every script, like in Python', () => {
    expect(wordsOf('Schools, should - start 9 a.m.!')).toHaveLength(5);
    expect(wordsOf('हमें स्कूल देर से')).toHaveLength(4);
  });
  test('only real changes count (SOLO-06)', () => {
    expect(changeRatio('Schools should start later.', 'schools should START later')).toBe(0);
    expect(changeRatio('one two three four', 'one two three five')).toBe(0.25);
    expect(changeRatio('one two', 'one two three four five six')).toBe(1);
    expect(changeRatio('', 'new')).toBe(1);
  });
  test('sure of every part or of none', () => {
    expect(
      overallConfidence([
        { confidence: 0.9, start_ms: 0, end_ms: 100 },
        { confidence: null, start_ms: 0, end_ms: 1 },
      ]),
    ).toBeNull();
    expect(
      overallConfidence([
        { confidence: 1, start_ms: 0, end_ms: 300 },
        { confidence: 0.6, start_ms: 300, end_ms: 400 },
      ]),
    ).toBe(0.9);
  });
  test('the evaluator gets numbered turns, corrected words, and no doubt outside SOLO', () => {
    const debate = { mode: 'duo', language: 'en', user_position: 'for', topic: { proposition: 'P.' } };
    const turns = [
      { _id: 't1', participant: 'opponent', content: 'No.', round: 0 },
      { _id: 't2', participant: 'user', content: 'Yes.', round: 1 },
      { _id: 't3', participant: 'user', content: ' ', round: 2 },
    ];
    const heard = [{ turn_id: 't2', confidence: 0.3, original_text: 'Yes.', original_segments: [] }];
    const { body, labels, hash } = evaluationInput(debate, turns, heard, false);
    expect(body.turns.map(({ id, participant }) => [id, participant])).toEqual([
      ['O1', 'context'],
      ['U1', 'user'],
    ]);
    expect(body.stt_confidence).toBeNull();
    expect(labels).toHaveLength(2);
    expect(evaluationInput({ ...debate, mode: 'solo' }, turns, heard, false).body.stt_confidence).toBe(0.3);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
