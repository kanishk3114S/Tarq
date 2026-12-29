import { discussionOf } from './discussion.js';
import { presentEvaluation } from './present.js';

/** A report with what stands around it: the noise band of its evaluator and the attempt before it. @param {any} dependencies */
export function createView({ evaluations, debates, turns, limits }) {
  const rules = limits.evaluation;

  async function bandOf(row) {
    const known = await evaluations.version(row.evaluator_version);
    return Math.max(limits.scoring.noise_band_min_points, known?.noise_band ?? 0);
  }
  async function previousOf(debate) {
    if (debate.attempt_number < 2) return null;
    const earlier = (await debates.attemptsOf(debate.user_id, debate.attempt_group_id))
      .filter((item) => item.attempt_number < debate.attempt_number)
      .sort((a, b) => b.attempt_number - a.attempt_number);
    const ready = await evaluations.readyOf(earlier.map(({ _id: id }) => id));
    const found = earlier.find(({ _id: id }) => ready.some((row) => row.debate_id === id));
    return found ? { debate: found, evaluation: ready.find((row) => row.debate_id === found._id) } : null;
  }
  async function present(debate, row) {
    const [band, previous] = await Promise.all([bandOf(row), previousOf(debate)]);
    const isOver = ['ready', 'not_scored'].includes(row.status);
    const discussion = debate.mode === 'group' && isOver ? discussionOf(await turns.spoken(debate._id)) : null;
    return presentEvaluation(row, { band, previous, debate, discussion, perDay: rules.retries_per_day });
  }

  return {
    present,
    /** The one thing to work on from the attempt before this one (PRD 23.1). @param {any} debate */
    async focusOf(debate) {
      const previous = await previousOf(debate);
      if (!previous) return null;
      const { report, criteria } = previous.evaluation.result;
      const { criterion, instruction } = report.next_step;
      const { name } = criteria.find(({ key }) => key === criterion) ?? { name: criterion };
      return { debate_id: previous.debate._id, criterion_name: name, instruction };
    },
  };
}
