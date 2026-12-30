import { changeOf, levelName, skillScores } from '../evaluations/arithmetic.js';
import { SKILLS } from '../evaluations/model.js';
import { MODES } from '../debates/model.js';

const LEAST_SKILLS = 4;
const AVERAGE_OF = 3;
const RECURS_FROM = 3;

/**
 * ANA-03: everything else that is stored about a score follows from the evaluation. One place says how, for saving,
 * for rebuilding and for the check at night.
 * @param {any} evaluation One that is `ready`.
 */
export function derivedOf(evaluation) {
  const { result, evaluator_version: version } = evaluation;
  const counts = Boolean(result.counts_in_trends && !evaluation.beta_language);
  const shared = {
    user_id: evaluation.user_id,
    debate_id: evaluation.debate_id,
    evaluation_id: evaluation._id,
    mode: evaluation.mode,
    eligible: counts,
    evaluator_version: version,
    scored_at: evaluation.completed_at,
  };
  return {
    skills: skillScores(result.criteria).map((item) => ({ ...shared, ...item })),
    debate: {
      score_summary: { total: result.overall, label: result.level_name },
      counts_in_trends: counts,
      evaluator_version: version,
    },
  };
}

/** The wording of a report moves no score, so another report writer breaks no line (TRUST-04). @param {string} version */
export const comparable = (version) => version.replace(/\.w\d+/, '');

/** ANA-01: only what the newest evaluator scored. @template {{evaluator_version: string}} T @param {T[]} rows Newest first. @returns {T[]} */
export const sameEvaluator = (rows) =>
  rows.filter((row) => comparable(row.evaluator_version) === comparable(rows[0].evaluator_version));

/** SKILL-01. Newest first, and each step back counts a little less. @param {number[]} scores @param {number} decay */
export function currentValue(scores, decay) {
  const weights = scores.map((_, k) => decay ** k);
  const total = scores.reduce((sum, score, k) => sum + score * weights[k], 0);
  return Math.round(total / weights.reduce((sum, weight) => sum + weight, 0));
}

/**
 * SKILL-01 to SKILL-03.
 * @param {Record<string, {score: number, evaluator_version: string}[]>} rows Newest first. @param {any} rules @param {number} band
 */
export function skillSummary(rows, rules, band) {
  const skills = SKILLS.map((skill) => {
    const scores = sameEvaluator(rows[skill] ?? [])
      .slice(0, rules.skill_window)
      .map(({ score }) => score);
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

/**
 * The mean of three debates in a row, starting over when the evaluator changes. Null until there are three.
 * @param {{value: number, version: string, counts: boolean}[]} points Oldest first. @returns {(number | null)[]}
 */
export function movingAverage(points) {
  let run = [];
  let version = null;
  return points.map((point) => {
    if (version !== comparable(point.version)) run = [];
    version = comparable(point.version);
    if (!point.counts) return null;
    run = [...run, point.value].slice(-AVERAGE_OF);
    return run.length < AVERAGE_OF ? null : Math.round(run.reduce((sum, value) => sum + value, 0) / AVERAGE_OF);
  });
}

/** First and latest attempt of each group (PRD 22.1), newest group first. @param {any[]} debates Scored, newest first. @param {number} band */
export function beforeAfter(debates, band) {
  const groups = Map.groupBy(debates, ({ attempt_group_id: group }) => group);
  return Array.from(groups.values())
    .filter((rows) => rows.length > 1)
    .map((rows) => {
      const [first, latest] = [rows.at(-1), rows[0]];
      const fair = first.counts_in_trends && latest.counts_in_trends && first.mode === latest.mode;
      const isComparable = fair && comparable(first.evaluator_version) === comparable(latest.evaluator_version);
      const end = (row) => ({
        debate_id: row._id,
        overall: row.score_summary.total,
        scored_at: row.completed_at.toISOString(),
      });
      return {
        title: latest.topic.title,
        language: latest.language,
        mode: latest.mode,
        attempts: rows.length,
        first: end(first),
        latest: end(latest),
        change: isComparable ? changeOf(first.score_summary.total, latest.score_summary.total, band) : 'not_comparable',
      };
    });
}

/** One kind of weakness in 3 or more of the last 10 reports. @param {any[]} evaluations Ready, newest first. @param {Map<string, any>} debates */
export function recurring(evaluations, debates) {
  const found = new Map();
  for (const { debate_id: id, result } of evaluations) {
    const debate = debates.get(id);
    if (!debate) continue;
    for (const type of new Set((result.report?.weakest ?? []).map((item) => item.weakness_type))) {
      found.set(type, [...(found.get(type) ?? []), { debate_id: id, title: debate.topic.title }]);
    }
  }
  return Array.from(found, ([type, reports]) => ({ weakness_type: type, reports }))
    .filter(({ reports }) => reports.length >= RECURS_FROM)
    .sort((a, b) => b.reports.length - a.reports.length || a.weakness_type.localeCompare(b.weakness_type));
}

/** What somebody practises, most often first. @param {any[]} debates */
export function practiceMix(debates) {
  const count = (keyOf) =>
    Array.from(Map.groupBy(debates, keyOf), ([key, rows]) => ({ key, count: rows.length })).sort(
      (a, b) => b.count - a.count || a.key.localeCompare(b.key),
    );
  return {
    total: debates.length,
    modes: count(({ mode }) => mode),
    categories: count(({ topic }) => topic.category),
    languages: count(({ language }) => language),
    sides: count(({ user_position: side }) => side),
  };
}

/** PRD 23.2: at least one level better. @param {any[]} repairs */
export const landedCount = (repairs) =>
  repairs.filter(({ level_before: from, level_after: to }) => to >= from + 1).length;

/**
 * PRD 40.3, `user_statistics`: only a cache of what is stored elsewhere.
 * @param {{debates: any[], repairs: any[]}} rows Scored debates and finished repairs of one person.
 */
export function statisticsOf({ debates, repairs }) {
  const newest = debates.toSorted((a, b) => b.completed_at - a.completed_at);
  const modes = MODES.map((mode) => {
    const totals = newest.filter((row) => row.mode === mode).map((row) => row.score_summary.total);
    return [
      mode,
      { scored: totals.length, latest: totals[0] ?? null, best: totals.length ? Math.max(...totals) : null },
    ];
  });
  const earned = [...debates, ...repairs]
    .filter(({ practice_day: day }) => day)
    .sort((a, b) => a.practiced_at - b.practiced_at || a.practice_day.localeCompare(b.practice_day));
  // The order they were earned in, and each day once.
  const days = [];
  for (const { practice_day: day } of earned) if (days.length === 0 || day > days.at(-1)) days.push(day);
  return {
    scored_debates: debates.length,
    modes: Object.fromEntries(modes),
    speaking_ms: debates.reduce((sum, row) => sum + row.user_speaking_ms, 0),
    repairs_landed: landedCount(repairs),
    days,
  };
}
