import { changeOf } from '../evaluations/arithmetic.js';
import { SKILLS } from '../evaluations/model.js';
import { comparable, derivedOf, skillSummary } from '../statistics/compute.js';

const STRONG = 4;
const STRONG_DEBATES = 3;
const MORE_DEBATES = 5;
const MODE_COUNT = 3;
const CATEGORY_COUNT = 5;
const TOP_LEVEL = 5;

const levelIn = ({ result }, matches) => Math.max(0, ...result.criteria.filter(matches).map(({ level }) => level ?? 0));
const topicOf = ({ topic }) => topic.topic_id ?? topic.proposition;

/** The skill that was weakest five debates ago is not any more. */
function leftWeakestBehind({ evaluations, rules, band }) {
  const counted = evaluations.filter(({ result }) => result.counts_in_trends);
  if (counted.length <= MORE_DEBATES) return false;
  const summary = (rows) => {
    const skills = rows.flatMap((row) => derivedOf(row).skills);
    const bySkill = Object.fromEntries(SKILLS.map((name) => [name, skills.filter(({ skill }) => skill === name)]));
    return skillSummary(bySkill, rules, band);
  };
  const former = summary(counted.slice(MORE_DEBATES)).weakest;
  if (!former) return false;
  const now = summary(counted);
  return now.weakest !== former && now.skills.find(({ skill }) => skill === former).value !== null;
}

/** A second try that is better by more than chance (TRUST-02). */
function secondWind({ debates, band }) {
  const groups = Map.groupBy(debates, ({ attempt_group_id: group }) => group);
  return Array.from(groups.values()).some((rows) => {
    const [first, second] = rows.toSorted((a, b) => a.attempt_number - b.attempt_number);
    if (!second || !first.counts_in_trends || !second.counts_in_trends) return false;
    if (first.mode !== second.mode || first.user_position !== second.user_position) return false;
    if (comparable(first.evaluator_version) !== comparable(second.evaluator_version)) return false;
    return changeOf(first.score_summary.total, second.score_summary.total, band) === 'up';
  });
}

/** Appendix C. Each asks one question of what is stored. None of them rewards a high score by itself. */
const RULES = {
  first_word: ({ debates }) => debates.length > 0,
  all_formats: ({ debates }) => new Set(debates.map(({ mode }) => mode)).size === MODE_COUNT,
  repair_1: ({ landed }) => landed >= 1,
  repair_10: ({ landed }) => landed >= 10,
  both_sides: ({ debates }) =>
    Map.groupBy(debates, topicOf)
      .values()
      .some((rows) => ['for', 'against'].every((side) => rows.some(({ user_position: taken }) => taken === side))),
  steelman: ({ evaluations }) =>
    evaluations.filter((row) => levelIn(row, ({ key }) => key === 'counterargument') >= STRONG).length >=
    STRONG_DEBATES,
  receipts: ({ evaluations }) =>
    evaluations.filter((row) => levelIn(row, ({ key }) => key === 'evidence') >= STRONG).length >= STRONG_DEBATES,
  second_wind: secondWind,
  weak_no_more: leftWeakestBehind,
  streak_7: ({ bestStreak }) => bestStreak >= 7,
  streak_30: ({ bestStreak }) => bestStreak >= 30,
  range_5: ({ debates }) => new Set(debates.map(({ topic }) => topic.category)).size >= CATEGORY_COUNT,
  bridge: ({ evaluations }) =>
    evaluations.some(
      (row) => row.mode === 'group' && levelIn(row, ({ key }) => key === 'constructiveness') >= TOP_LEVEL,
    ),
};
export const CODES = Object.keys(RULES);

/**
 * @param {{debates: any[], evaluations: any[], landed: number, bestStreak: number, rules: any, band: number}} facts
 * Scored debates and ready evaluations, newest first. @param {string[]} [known] Codes that were unlocked before.
 */
export const newlyEarned = (facts, known = []) => CODES.filter((code) => !known.includes(code) && RULES[code](facts));
