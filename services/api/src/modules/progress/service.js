import { levelName } from '../evaluations/arithmetic.js';
import { MODES } from '../debates/model.js';
import { SKILLS } from '../evaluations/model.js';

const POINTS_PER_MODE = 60;
const POINTS_PER_SKILL = 30;
const LEAST_SKILLS = 4;

/** SKILL-01. Newest first, and each step back counts a little less. @param {number[]} scores @param {number} decay */
export function currentValue(scores, decay) {
  const weights = scores.map((_, k) => decay ** k);
  const total = scores.reduce((sum, score, k) => sum + score * weights[k], 0);
  return Math.round(total / weights.reduce((sum, weight) => sum + weight, 0));
}

/**
 * SKILL-01 to SKILL-03.
 * @param {Record<string, {score: number}[]>} rows Newest first. @param {any} rules @param {number} band
 */
export function skillSummary(rows, rules, band) {
  const skills = SKILLS.map((skill) => {
    const scores = (rows[skill] ?? []).slice(0, rules.skill_window).map(({ score }) => score);
    const enough = scores.length >= rules.skill_min_scores;
    const value = enough ? currentValue(scores, rules.skill_decay) : null;
    return {
      skill,
      value,
      level_name: value === null ? null : levelName(value),
      eligible_scores: scores.length,
      needed: Math.max(0, rules.skill_min_scores - scores.length),
    };
  });
  const known = skills.filter(({ value }) => value !== null).sort((a, b) => b.value - a.value);
  const clear = known.length >= LEAST_SKILLS && known[0].value - known.at(-1).value > band;
  return {
    skills,
    strongest: clear ? known[0].skill : null,
    weakest: clear ? known.at(-1).skill : null,
    noise_band: band,
  };
}

/** @param {{evaluations: any, debates: any, rules: any}} dependencies `rules` is limits.scoring. */
export function createProgress({ evaluations, debates, rules }) {
  const band = rules.noise_band_min_points;
  return {
    /** @param {any} userId */
    skills: async (userId) => skillSummary(await evaluations.skills(userId, rules.skill_window), rules, band),
    /** Oldest first, one line per mode and never an average of modes (D-07). @param {any} userId */
    async progress(userId) {
      const [scored, bySkill] = await Promise.all([
        debates.scoredWithVersion(userId, POINTS_PER_MODE * MODES.length),
        evaluations.skills(userId, POINTS_PER_SKILL),
      ]);
      const modes = MODES.map((mode) => [
        mode,
        scored
          .filter((row) => row.mode === mode)
          .slice(0, POINTS_PER_MODE)
          .reverse()
          .map((row) => ({
            debate_id: row._id,
            mode,
            overall: row.score_summary.total,
            scored_at: row.completed_at.toISOString(),
            evaluator_version: row.evaluator_version,
            counts: row.counts_in_trends,
          })),
      ]);
      const points = SKILLS.map((skill) => ({
        skill,
        points: bySkill[skill].toReversed().map((row) => ({
          debate_id: row.debate_id,
          score: row.score,
          scored_at: row.scored_at.toISOString(),
          evaluator_version: row.evaluator_version,
        })),
      }));
      return { modes: Object.fromEntries(modes), skill_points: points, noise_band: band };
    },
  };
}
