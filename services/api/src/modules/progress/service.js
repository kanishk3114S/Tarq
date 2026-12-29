import { MODES } from '../debates/model.js';
import { SKILLS } from '../evaluations/model.js';
import {
  beforeAfter,
  landedCount,
  movingAverage,
  practiceMix,
  recurring,
  skillSummary,
} from '../statistics/compute.js';

const POINTS_PER_MODE = 60;
const POINTS_PER_SKILL = 30;
const GROUPS = 20;
const REPORTS = 10;

/**
 * The progress page (PRD 22). Every number follows from stored evaluations, and one place says how (ANA-03).
 * @param {{evaluations: any, debates: any, repairs: any, rules: any}} dependencies `rules` is limits.scoring.
 */
export function createProgress({ evaluations, debates, repairs, rules }) {
  const band = rules.noise_band_min_points;
  const withAverage = (rows, value, counts = () => true) => {
    const averages = movingAverage(
      rows.map((row) => ({ value: value(row), version: row.evaluator_version, counts: counts(row) })),
    );
    return rows.map((row, index) => ({ ...row, average: averages[index] }));
  };

  return {
    /** @param {any} userId */
    skills: async (userId) => skillSummary(await evaluations.skills(userId, rules.skill_window), rules, band),

    /** Oldest first, one line per mode and never an average of modes (D-07). @param {any} userId */
    async progress(userId) {
      const [scored, bySkill, latest] = await Promise.all([
        debates.history(userId),
        evaluations.skills(userId, POINTS_PER_SKILL),
        evaluations.newestReady(userId, REPORTS),
      ]);
      const modes = MODES.map((mode) => {
        const rows = scored.filter((row) => row.mode === mode).reverse();
        const points = withAverage(
          rows,
          (row) => row.score_summary.total,
          (row) => row.counts_in_trends,
        );
        return [
          mode,
          points.slice(-POINTS_PER_MODE).map((row) => ({
            debate_id: row._id,
            mode,
            overall: row.score_summary.total,
            average: row.average,
            scored_at: row.completed_at.toISOString(),
            evaluator_version: row.evaluator_version,
            counts: row.counts_in_trends,
          })),
        ];
      });
      const points = SKILLS.map((skill) => ({
        skill,
        points: withAverage(bySkill[skill].toReversed(), (row) => row.score).map((row) => ({
          debate_id: row.debate_id,
          score: row.score,
          average: row.average,
          scored_at: row.scored_at.toISOString(),
          evaluator_version: row.evaluator_version,
        })),
      }));
      return {
        modes: Object.fromEntries(modes),
        skill_points: points,
        noise_band: band,
        before_after: beforeAfter(scored, band).slice(0, GROUPS),
        recurring: recurring(latest, new Map(scored.map((row) => [row._id, row]))),
        reports_looked_at: latest.length,
      };
    },

    /** @param {any} userId */
    practice: async (userId) => ({
      ...practiceMix(await debates.history(userId)),
      repairs_landed: landedCount(await repairs.finished(userId)),
    }),
  };
}
