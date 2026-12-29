const OFFSET = { low: 4, mid: 10, high: 16 };
const NAMES = [
  [20, 'Very weak'],
  [40, 'Weak'],
  [60, 'Adequate'],
  [80, 'Strong'],
  [96, 'Excellent'],
];
const RELEVANCE_CAP = 35;

/** SCORE-02. @param {number} level @param {'low' | 'mid' | 'high'} placement */
export const levelScore = (level, placement) => (level === 0 ? 0 : (level - 1) * 20 + OFFSET[placement]);
/** @param {number} score */
export const levelName = (score) => NAMES.find(([top]) => score <= top)[1];

/**
 * D-05: Python computes, Node computes again, and only equal numbers are stored. Everything here follows from the
 * levels, the placements and `config/rubrics.json`.
 * @param {any} result A document that already matches the `evaluation-result` contract.
 * @param {{key: string, weight: number, skill: string | null}[]} rubric
 * @returns {string[]} What does not add up. Empty when everything does.
 */
export function scoreProblems(result, rubric) {
  if (result.status !== 'scored') {
    const empty = result.overall === null && result.level_name === null && !result.criteria.length && !result.report;
    return empty && result.reason ? [] : ['a result without a score carries one'];
  }
  const problems = [];
  const expected = rubric.map(({ key, weight, skill }) => `${key}:${weight}:${skill}`).join();
  if (result.criteria.map(({ key, weight, skill }) => `${key}:${weight}:${skill}`).join() !== expected) {
    return ['criteria or weights are not those of the rubric'];
  }
  for (const { key, level, placement, score, level_name: name, quotes } of result.criteria) {
    const right = level === null ? null : levelScore(level, placement);
    if (score !== right || name !== (right === null ? null : levelName(right))) problems.push(`${key}: wrong score`);
    if (level >= 2 && !quotes.length) problems.push(`${key}: no quote`);
  }
  const valid = result.criteria.filter(({ score }) => score !== null);
  const missing = result.criteria.filter(({ score }) => score === null);
  // SCORE-04
  if (missing.length >= 2 || missing.some(({ skill }) => skill === 'logic')) problems.push('too much is missing');
  const weight = valid.reduce((sum, row) => sum + row.weight, 0);
  const total = valid.reduce((sum, row) => sum + row.weight * row.score, 0);
  const mean = weight ? Math.floor((2 * total + weight) / (2 * weight)) : 0;
  const offTopic = valid.some(({ skill, level }) => skill === 'relevance' && level <= 1);
  const overall = offTopic ? Math.min(mean, RELEVANCE_CAP) : mean;
  if (result.overall !== overall || result.level_name !== levelName(overall)) problems.push('wrong overall score');
  if (result.labels.includes('relevance_capped') !== (offTopic && mean > RELEVANCE_CAP)) problems.push('wrong cap');
  const uncounted = result.labels.some((label) => label === 'low_confidence' || label === 'edited_transcript');
  if (result.counts_in_trends === uncounted) problems.push('counts in trends against its labels');
  return problems;
}

/**
 * One score per skill. DUO has two criteria for `counterargument`, which count as their mean (PRD 9.3).
 * @param {{skill: string | null, score: number | null}[]} criteria @returns {{skill: string, score: number}[]}
 */
export function skillScores(criteria) {
  const bySkill = Map.groupBy(
    criteria.filter(({ skill, score }) => skill && score !== null),
    ({ skill }) => skill,
  );
  return Array.from(bySkill, ([skill, rows]) => ({
    skill,
    score: Math.round(rows.reduce((sum, { score }) => sum + score, 0) / rows.length),
  }));
}

/** TRUST-02. A change inside the noise band is no change. @param {number} before @param {number} after @param {number} band */
export const changeOf = (before, after, band) =>
  Math.abs(after - before) <= band ? 'same' : after > before ? 'up' : 'down';
