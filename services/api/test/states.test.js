import { describe, expect, test } from 'vitest';
import { assertPossible, setupFor } from '../src/modules/debates/setup.js';
import { startOfDay } from '../src/modules/debates/history.js';
import { STATES, TRANSITIONS, canMove } from '../src/modules/debates/states.js';
import { checkContract } from '../src/platform/contracts.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { DUO, GROUP, SOLO } from './debate-people.js';

/** PRD 8.1, written out again on purpose. */
const ALLOWED = [
  'draft>active',
  'draft>cancelled',
  'draft>expired',
  'active>paused',
  'active>ending',
  'active>cancelled',
  'active>abandoned',
  'paused>active',
  'paused>ending',
  'paused>cancelled',
  'paused>abandoned',
  'ending>evaluating',
  'ending>completed',
  'evaluating>completed',
  'evaluating>evaluation_failed',
  'evaluation_failed>evaluating',
  'abandoned>evaluating', // LIFE-04
];

describe('changes of state', () => {
  test('knows the ten states', () => expect(STATES).toHaveLength(10));
  test.each(STATES.flatMap((from) => STATES.map((to) => [from, to])))('%s to %s', (from, to) => {
    expect(canMove(from, to)).toBe(ALLOWED.includes(`${from}>${to}`));
  });
  test('a name that every object has is not a state', () => {
    expect(canMove('constructor', 'active')).toBe(false);
    expect(canMove('toString', 'length')).toBe(false);
  });
  test('the table cannot be changed while running', () => expect(Object.isFrozen(TRANSITIONS)).toBe(true));
});

describe('choices in the contract and in config/limits.json are the same', () => {
  const { limits } = loadProductConfig();
  const topic = { topic_id: `top_${'0'.repeat(32)}` };
  const accepted = (setup, config) => checkContract('debate-create-request', { topic, ...setup, config }).valid;
  test.each(Array.from({ length: 12 }, (_, i) => i))('%i', (n) => {
    expect(accepted(SOLO, { length_minutes: n })).toBe(limits.solo.length_minutes.includes(n));
    expect(accepted(DUO, { ...DUO.config, rounds: n })).toBe(limits.duo.rounds.includes(n));
    expect(accepted(GROUP, { ...GROUP.config, rounds: n })).toBe(limits.group.rounds.includes(n));
  });
});

describe('setup starts with (SETUP-01)', () => {
  const { limits } = loadProductConfig();
  const user = {
    debate_language: 'hi',
    goals: ['interviews'],
    settings: {
      debate: { difficulty: 'advanced', personality: 'socratic', speed: 1.7 },
      privacy: { keep_audio: false },
    },
  };
  test('what the person told us', () => {
    const setup = setupFor(user, {}, limits);
    expect(setup.solo).toMatchObject({ available: false, from: 'profile' });
    expect(setup.solo.defaults).toMatchObject({
      language: 'hi',
      difficulty: 'advanced',
      config: { length_minutes: 2 },
    });
    expect(setup.duo.defaults.config).toEqual({ rounds: 5, personality: 'socratic', voice: null, speed: 1.2 });
    expect(checkContract('debate-setup', { modes: setup })).toEqual({ valid: true, issues: [] });
  });
  test('the last debate in that mode, except that recording follows the saved preference (REC-02)', () => {
    const last = { ...SOLO, keep_audio: true, config: { length_minutes: 10 } };
    const setup = setupFor(user, { solo: last }, limits);
    expect(setup.solo.from).toBe('last_debate');
    expect(setup.solo.defaults).toMatchObject({ language: 'en', config: { length_minutes: 10 }, keep_audio: false });
    expect(setup.duo.from).toBe('profile');
  });
});

test('an aggressive opponent is not offered for a careful topic (PRD 46.3)', () => {
  const debate = { ...DUO, topic: { sensitivity: 'careful' }, config: { ...DUO.config, personality: 'aggressive' } };
  expect(() => assertPossible(debate)).toThrow('calmer');
  expect(() => assertPossible({ ...debate, topic: { sensitivity: 'standard' } })).not.toThrow();
});

test.each([
  ['2026-12-28', 'Asia/Kolkata', '2026-12-27T18:30:00.000Z'],
  ['2026-12-28', 'UTC', '2026-12-28T00:00:00.000Z'],
  ['2026-03-08', 'America/New_York', '2026-03-08T05:00:00.000Z'],
  ['2026-03-09', 'America/New_York', '2026-03-09T04:00:00.000Z'],
  ['2026-11-02', 'America/New_York', '2026-11-02T05:00:00.000Z'],
])('%s starts in %s at %s', (day, zone, expected) => {
  expect(startOfDay(day, zone).toISOString()).toBe(expected);
});
