import { describe, expect, test } from 'vitest';
import { CODES, newlyEarned } from '../src/modules/practice/achievements.js';
import { practiceZone, streakOf } from '../src/modules/practice/streak.js';
import {
  beforeAfter,
  movingAverage,
  practiceMix,
  recurring,
  sameEvaluator,
  statisticsOf,
} from '../src/modules/statistics/compute.js';
import { addDays, afterQuietHours, daysBetween, localDay, weekday } from '../src/platform/local-time.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { scored } from './debate-ai.js';

const { limits } = loadProductConfig();
const at = (iso) => new Date(iso);
/** `count` days in a row from `first`. */
const run = (first, count) => Array.from({ length: count }, (_, index) => addDays(first, index));

describe('which day it is (STREAK-01)', () => {
  test.each([
    ['Asia/Kolkata', '2026-12-29T18:29:00Z', '2026-12-29', '2026-12-29T18:31:00Z', '2026-12-30'],
    ['America/New_York', '2026-12-30T04:59:00Z', '2026-12-29', '2026-12-30T05:01:00Z', '2026-12-30'],
    ['UTC', '2026-12-29T23:59:00Z', '2026-12-29', '2026-12-30T00:01:00Z', '2026-12-30'],
  ])('%s: 23:59 and 00:01 are two days', (zone, before, day, after, next) => {
    expect(localDay(at(before), zone)).toBe(day);
    expect(localDay(at(after), zone)).toBe(next);
  });

  test('the short day in spring and the long day in autumn are one day each', () => {
    const zone = 'America/New_York';
    // 8 March 2026 has 23 hours and 1 November 2026 has 25.
    expect(['2026-03-08T05:01:00Z', '2026-03-09T03:59:00Z'].map((iso) => localDay(at(iso), zone))).toEqual([
      '2026-03-08',
      '2026-03-08',
    ]);
    expect(['2026-11-01T04:01:00Z', '2026-11-02T04:59:00Z'].map((iso) => localDay(at(iso), zone))).toEqual([
      '2026-11-01',
      '2026-11-01',
    ]);
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(daysBetween('2026-10-31', '2026-11-02')).toBe(2);
    expect(streakOf(run('2026-03-06', 5), '2026-03-10').current).toBe(5);
    expect(streakOf(run('2026-10-30', 5), '2026-11-03').current).toBe(5);
  });
  test('Monday is the first day of a week', () => {
    expect([weekday('2026-12-28'), weekday('2027-01-03')]).toEqual([1, 7]);
  });
});

describe('streaks (STREAK-02 to STREAK-04)', () => {
  test('nothing yet, one day, and today that is not over', () => {
    expect(streakOf([], '2026-12-29')).toMatchObject({ current: 0, best: 0, freezes: 0, lost: null, last_day: null });
    expect(streakOf(['2026-12-29'], '2026-12-29')).toMatchObject({ current: 1, done_today: true });
    expect(streakOf(['2026-12-28'], '2026-12-29')).toMatchObject({ current: 1, done_today: false, lost: null });
  });
  test('a freeze comes with day 7 and with day 14, and never a third', () => {
    const freezes = (count) => streakOf(run('2026-01-01', count), addDays('2026-01-01', count - 1)).freezes;
    expect([6, 7, 13, 14, 21, 28].map(freezes)).toEqual([0, 1, 1, 2, 2, 2]);
  });
  test('a missed day takes one by itself, and the streak goes on', () => {
    const days = [...run('2026-01-01', 7), '2026-01-09'];
    expect(streakOf(run('2026-01-01', 7), '2026-01-09')).toMatchObject({ current: 7, freezes: 0, freeze_used: true });
    expect(streakOf(days, '2026-01-09')).toMatchObject({ current: 8, freezes: 0, freeze_used: true, lost: null });
    // The next missed day finds none.
    expect(streakOf([...days, '2026-01-11'], '2026-01-11')).toMatchObject({ current: 1, best: 8 });
  });
  test('two held freezes cover two days in a row and not three', () => {
    const days = run('2026-01-01', 14);
    expect(streakOf(days, '2026-01-17')).toMatchObject({ current: 14, freezes: 0 });
    expect(streakOf(days, '2026-01-18')).toMatchObject({ current: 0, best: 14, lost: 14, freezes: 0 });
  });
  test('without a freeze it is lost, said once, and the best stays', () => {
    const days = run('2026-01-01', 3);
    expect(streakOf(days, '2026-01-05')).toMatchObject({ current: 0, best: 3, lost: 3, freeze_used: false });
    expect(streakOf([...days, '2026-01-06'], '2026-01-06')).toMatchObject({ current: 1, best: 3, lost: null });
  });
  test('a day that comes twice after a flight west counts once and takes nothing away', () => {
    expect(streakOf(['2026-01-01', '2026-01-02', '2026-01-01', '2026-01-03'], '2026-01-03')).toMatchObject({
      current: 3,
      best: 3,
    });
    expect(streakOf(['2026-01-02'], '2026-01-01')).toMatchObject({ current: 1, done_today: true });
  });

  test('the time zone may move once in seven days (STREAK-03)', () => {
    const now = at('2026-12-29T12:00:00Z');
    const first = practiceZone({ timezone: 'Asia/Kolkata' }, now);
    expect(first).toMatchObject({ name: 'Asia/Kolkata', changed: true });
    // Setting it up is not a change, so the first real one is free.
    const moved = practiceZone({ timezone: 'UTC', practice_zone: first }, now);
    expect(moved).toEqual({ name: 'UTC', since: now, changed: true });
    const soon = at('2027-01-05T11:59:00Z');
    expect(practiceZone({ timezone: 'America/New_York', practice_zone: moved }, soon)).toMatchObject({
      name: 'UTC',
      changed: false,
    });
    const later = at('2027-01-05T12:00:00Z');
    expect(practiceZone({ timezone: 'America/New_York', practice_zone: moved }, later)).toMatchObject({
      name: 'America/New_York',
      changed: true,
    });
  });
  test('the days that were earned stay as they are in any zone', () => {
    const rows = run('2026-01-01', 3).map((day) => ({
      ...{ mode: 'solo', score_summary: { total: 50 }, user_speaking_ms: 0 },
      practice_day: day,
      practiced_at: at(`${day}T12:00:00Z`),
      // Evaluated much later. That has no say in it.
      completed_at: at('2026-02-01T00:00:00Z'),
    }));
    expect(statisticsOf({ debates: rows.toReversed(), repairs: [] }).days).toEqual(run('2026-01-01', 3));
  });
});

test('quiet hours end at nine in the morning, also when the clock changes that night (NOTIF-01)', () => {
  const quiet = { from: 21, until: 9 };
  const next = (iso, zone) => afterQuietHours(at(iso), zone, quiet).toISOString();
  expect(next('2026-12-29T10:00:00Z', 'Asia/Kolkata')).toBe('2026-12-29T10:00:00.000Z');
  expect(next('2026-12-29T15:30:00Z', 'Asia/Kolkata')).toBe('2026-12-30T03:30:00.000Z');
  expect(next('2026-12-29T15:29:00Z', 'Asia/Kolkata')).toBe('2026-12-29T15:29:00.000Z');
  expect(next('2026-03-08T04:00:00Z', 'America/New_York')).toBe('2026-03-08T13:00:00.000Z');
  expect(next('2026-12-29T18:20:00Z', 'Asia/Kathmandu')).toBe('2026-12-30T03:15:00.000Z');
});

describe('what follows from the reports (PRD 22.1)', () => {
  const point = (value, version = 'r1.j1.w1.s1.m', counts = true) => ({ value, version, counts });
  const debate = (id, extra = {}) => ({
    _id: id,
    mode: 'solo',
    attempt_group_id: id,
    attempt_number: 1,
    score_summary: { total: 50 },
    counts_in_trends: true,
    evaluator_version: 'r1.j1.w1.s1.m',
    completed_at: at('2026-01-01T00:00:00Z'),
    language: 'en',
    user_position: 'for',
    user_speaking_ms: 1000,
    topic: { title: `Topic ${id}`, category: 'society', topic_id: id },
    ...extra,
  });

  test('the average of three starts over with another judge, but not with another writer (TRUST-04)', () => {
    const points = [point(40), point(50), point(60), point(70, 'r1.j1.w2.s1.m'), point(80, 'r1.j2.w2.s1.m')];
    expect(movingAverage(points)).toEqual([null, null, 50, 60, null]);
    expect(movingAverage([point(40), point(90, undefined, false), point(50), point(60)])).toEqual([
      null,
      null,
      null,
      50,
    ]);
  });
  test('skills only use what the newest judge scored (ANA-01)', () => {
    const rows = ['r1.j2.w1.s1.m', 'r1.j2.w3.s1.m', 'r1.j1.w1.s1.m'].map((version) => ({ evaluator_version: version }));
    expect(sameEvaluator(rows)).toHaveLength(2);
    expect(sameEvaluator([])).toEqual([]);
  });
  test('first and latest try, and "not comparable" said where it is so (TRUST-02)', () => {
    const second = debate('b', { attempt_group_id: 'a', attempt_number: 2 });
    const change = (extra) => beforeAfter([{ ...second, ...extra }, debate('a'), debate('c')], 4)[0].change;
    expect(change({ score_summary: { total: 54 } })).toBe('same');
    expect(change({ score_summary: { total: 55 } })).toBe('up');
    expect(change({ score_summary: { total: 45 } })).toBe('down');
    expect(change({ counts_in_trends: false })).toBe('not_comparable');
    expect(change({ evaluator_version: 'r2.j1.w1.s1.m' })).toBe('not_comparable');
    expect(beforeAfter([second, debate('a'), debate('c')], 4)).toHaveLength(1);
  });
  test('a weakness recurs from the third report, and twice in one report is once', () => {
    const report = (id, ...types) => ({
      debate_id: id,
      result: { report: { weakest: types.map((type) => ({ weakness_type: type })) } },
    });
    const all = [report('a', 'vague', 'vague'), report('b', 'vague'), report('c', 'vague', 'circular')];
    const debates = new Map(['a', 'b', 'c'].map((id) => [id, debate(id)]));
    expect(recurring(all, debates)).toEqual([
      { weakness_type: 'vague', reports: ['a', 'b', 'c'].map((id) => ({ debate_id: id, title: `Topic ${id}` })) },
    ]);
    expect(recurring(all.slice(1), debates)).toEqual([]);
  });
  test('the mix counts and leaves out what never happened', () => {
    const mix = practiceMix([debate('a'), debate('b', { mode: 'duo' }), debate('c')]);
    expect(mix).toMatchObject({
      total: 3,
      modes: [
        { key: 'solo', count: 2 },
        { key: 'duo', count: 1 },
      ],
    });
    expect(practiceMix([])).toEqual({ total: 0, modes: [], categories: [], languages: [], sides: [] });
  });

  describe('achievements (Appendix C)', () => {
    const report = (mode, level = 3, extra = {}) => ({
      ...{ _id: 'evl', user_id: 'u', debate_id: 'd', mode, completed_at: at('2026-01-01T00:00:00Z') },
      evaluator_version: 'r1.j1.w1.s1.m',
      result: scored(mode, level, extra),
    });
    const facts = (extra) => ({
      ...{ debates: [], evaluations: [], landed: 0, bestStreak: 0, rules: limits.scoring, band: 4 },
      ...extra,
    });
    const earned = (extra) => newlyEarned(facts(extra));

    test('nothing for nothing, and never one that is known', () => {
      expect(earned({})).toEqual([]);
      expect(earned({ debates: [debate('a')] })).toEqual(['first_word']);
      expect(newlyEarned(facts({ debates: [debate('a')] }), ['first_word'])).toEqual([]);
      expect(CODES).toHaveLength(13);
    });
    test('formats, categories and both sides', () => {
      const categories = ['society', 'science', 'ethics', 'sports', 'business'];
      const wide = categories.map((category, i) =>
        debate(`d${i}`, { mode: ['solo', 'duo', 'group'][i % 3], topic: { category, topic_id: `t${i}`, title: 'x' } }),
      );
      expect(earned({ debates: wide })).toEqual(expect.arrayContaining(['all_formats', 'range_5']));
      const other = debate('b', { user_position: 'against', topic: debate('a').topic });
      expect(earned({ debates: [debate('a'), other] })).toContain('both_sides');
      expect(earned({ debates: [debate('a'), { ...other, user_position: 'explore' }] })).not.toContain('both_sides');
    });
    test('repairs and streaks', () => {
      expect(earned({ landed: 1, bestStreak: 6 })).toEqual(['repair_1']);
      expect(earned({ landed: 10, bestStreak: 30 })).toEqual(['repair_1', 'repair_10', 'streak_7', 'streak_30']);
    });
    test('evidence and counterargument count in three debates, constructiveness once', () => {
      const strong = [report('solo', 4), report('duo', 4), report('solo', 5)];
      expect(earned({ evaluations: strong })).toEqual(expect.arrayContaining(['steelman', 'receipts']));
      expect(earned({ evaluations: strong.slice(1) })).toEqual([]);
      expect(earned({ evaluations: [report('group', 5)] })).toEqual(['bridge']);
      expect(earned({ evaluations: [report('group', 4)] })).toEqual([]);
    });
    test('a second try must beat the first by more than chance', () => {
      const pair = (total, extra) => [
        debate('b', { attempt_group_id: 'a', attempt_number: 2, score_summary: { total }, ...extra }),
        debate('a'),
      ];
      expect(earned({ debates: pair(55) })).toContain('second_wind');
      expect(earned({ debates: pair(54) })).not.toContain('second_wind');
      expect(earned({ debates: pair(80, { counts_in_trends: false }) })).not.toContain('second_wind');
    });
    test('the weakest skill of five debates ago is the weakest no more', () => {
      const withEvidence = (level) => {
        const row = report('solo', 3);
        row.result.criteria = row.result.criteria.map((item) =>
          item.key === 'evidence' ? { ...item, level, score: level * 20 - 10 } : item,
        );
        return row;
      };
      const before = [1, 1, 1].map(withEvidence);
      expect(earned({ evaluations: [...[5, 5, 5, 5, 5].map(withEvidence), ...before] })).toContain('weak_no_more');
      expect(earned({ evaluations: [...[1, 1, 1, 1, 1].map(withEvidence), ...before] })).not.toContain('weak_no_more');
      expect(earned({ evaluations: [...[5, 5, 5, 5].map(withEvidence), ...before] })).not.toContain('weak_no_more');
    });
  });
});
