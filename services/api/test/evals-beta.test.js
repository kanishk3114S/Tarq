import { describe, expect, test } from 'vitest';
import { presentEvaluation } from '../src/modules/evaluations/present.js';
import { derivedOf } from '../src/modules/statistics/compute.js';

const sampleEval = (overrides = {}) => ({
  _id: 'evl_' + 'a'.repeat(32),
  debate_id: 'dbt_' + 'b'.repeat(32),
  user_id: 'usr_1',
  mode: 'solo',
  status: 'ready',
  stage: null,
  evaluator_version: 'r1.j1.w2.s1.fake',
  beta_language: false,
  turns: [],
  feedback: null,
  fairness: null,
  manual_retries: [],
  next_retry_at: null,
  created_at: new Date('2026-12-30T00:00:00Z'),
  completed_at: new Date('2026-12-30T00:01:00Z'),
  result: {
    overall: 60,
    level_name: 'Adequate',
    labels: [],
    counts_in_trends: true,
    user_words: 120,
    edited_ratio: 0,
    criteria: [
      {
        key: 'logic',
        name: 'Logic',
        weight: 100,
        skill: 'logic',
        level: 3,
        placement: 'mid',
        score: 60,
        level_name: 'Adequate',
        quotes: [],
      },
    ],
    report: null,
    turn_tags: [],
  },
  ...overrides,
});

describe('EVALS-03: beta_language keeps scores out of progress, skills, and comparisons', () => {
  test('derivedOf excludes beta_language scores from skills and debate trends', () => {
    const beta = derivedOf(sampleEval({ beta_language: true }));
    expect(beta.debate.counts_in_trends).toBe(false);
    expect(beta.skills.every((s) => s.eligible === false)).toBe(true);

    const normal = derivedOf(sampleEval({ beta_language: false }));
    expect(normal.debate.counts_in_trends).toBe(true);
    expect(normal.skills.every((s) => s.eligible === true)).toBe(true);
  });

  test('presentEvaluation adds beta_language label, disables trends, and blocks mixing in comparisons', () => {
    const debate = { _id: 'dbt_' + 'b'.repeat(32), mode: 'solo', language: 'hi' };
    const earlierDebate = { _id: 'dbt_' + 'c'.repeat(32), mode: 'solo', attempt_number: 1, user_position: 'for' };
    const betaRow = sampleEval({ beta_language: true });
    const normalRow = sampleEval({ beta_language: false });

    const presentedBeta = presentEvaluation(betaRow, {
      band: 4,
      perDay: 3,
      previous: { debate: earlierDebate, evaluation: normalRow },
      debate,
      discussion: null,
    });
    expect(presentedBeta.labels).toContain('beta_language');
    expect(presentedBeta.counts_in_trends).toBe(false);
    expect(presentedBeta.previous.comparable).toBe(false);
    expect(presentedBeta.previous.change).toBe('not_comparable');

    // Removing the language from beta_languages later must not mix old beta scores with new non-beta scores.
    const presentedAfter = presentEvaluation(normalRow, {
      band: 4,
      perDay: 3,
      previous: { debate: earlierDebate, evaluation: betaRow },
      debate,
      discussion: null,
    });
    expect(presentedAfter.labels).not.toContain('beta_language');
    expect(presentedAfter.counts_in_trends).toBe(true);
    expect(presentedAfter.previous.comparable).toBe(false);
    expect(presentedAfter.previous.change).toBe('not_comparable');
  });
});
