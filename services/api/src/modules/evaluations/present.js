import { changeOf } from './arithmetic.js';
import { comparable as comparableVersion } from '../statistics/compute.js';

const iso = (date) => date?.toISOString() ?? null;
const DAY_MS = 24 * 60 * 60 * 1000;

/** How many of the person's own retries are left in the last 24 hours. @param {any} row @param {number} perDay */
export const retriesLeft = (row, perDay) =>
  Math.max(0, perDay - row.manual_retries.filter((at) => at.getTime() > Date.now() - DAY_MS).length);

/**
 * A report as its owner sees it (PRD 11). Cost and prompt findings stay inside.
 * @param {any} row @param {{band: number, perDay: number, previous: {debate: any, evaluation: any} | null, debate: any, discussion: object | null}} context
 */
export function presentEvaluation(row, { band, perDay, previous, debate, discussion }) {
  const result = row.result ?? {};
  const labels = result.labels ?? [];
  const isBeta = Boolean(row.beta_language);
  const shownLabels = isBeta && !labels.includes('beta_language') ? [...labels, 'beta_language'] : labels;
  return {
    id: row._id,
    debate_id: row.debate_id,
    status: row.status,
    stage: row.status === 'running' ? (row.stage ?? 'reading') : null,
    reason: row.status === 'failed' ? 'provider_failed' : (result.reason ?? null),
    evaluator_version: row.status === 'running' ? null : row.evaluator_version,
    noise_band: band,
    overall: result.overall ?? null,
    level_name: result.level_name ?? null,
    labels: shownLabels,
    counts_in_trends: Boolean(result.counts_in_trends && !isBeta),
    user_words: result.user_words ?? 0,
    edited_ratio: result.edited_ratio ?? 0,
    criteria: result.criteria ?? [],
    report: result.report ?? null,
    turn_tags: result.turn_tags ?? [],
    turns: row.turns.map(({ label, turn_id, round }) => ({ label, turn_id, round })),
    discussion,
    fairness: presentFairness(row),
    previous: previous && row.status === 'ready' ? compare(row, previous, band, debate) : null,
    retries_left: row.status === 'failed' ? retriesLeft(row, perDay) : perDay,
    next_retry_at: row.status === 'failed' ? iso(row.next_retry_at) : null,
    feedback: row.feedback && { fair: row.feedback.fair, reason: row.feedback.reason, shared: row.feedback.shared },
    created_at: iso(row.created_at),
    completed_at: iso(row.completed_at),
  };
}

/** @param {any} row */
function presentFairness({ status, fairness }) {
  if (status !== 'ready' || !fairness) return null;
  const points = fairness.points.map(({ text, treatment, quote, note }) => ({ text, treatment, quote, note }));
  return { status: fairness.status, debate_id: fairness.debate_id, points };
}

/** SOLO-10 and TRUST-02. Another evaluator or a rewritten transcript cannot be compared. */
function compare(row, { debate: earlier, evaluation }, band, debate) {
  const [now, before] = [row.result, evaluation.result];
  // Another way of wording a report changes no score.
  const sameJudge = comparableVersion(row.evaluator_version) === comparableVersion(evaluation.evaluator_version);
  const comparable =
    sameJudge && now.counts_in_trends && before.counts_in_trends && !row.beta_language && !evaluation.beta_language;
  return {
    debate_id: earlier._id,
    attempt_number: earlier.attempt_number,
    user_position: earlier.user_position,
    overall: before.overall,
    level_name: before.level_name,
    criteria: before.criteria.map(({ key, score }) => ({ key, score })),
    comparable: comparable && earlier.mode === debate.mode,
    change: comparable ? changeOf(before.overall, now.overall, band) : 'not_comparable',
  };
}
