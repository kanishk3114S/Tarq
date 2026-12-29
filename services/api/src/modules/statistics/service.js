import { isDeepStrictEqual } from 'node:util';
import { inTransaction } from '../../platform/db.js';
import { derivedOf, statisticsOf } from './compute.js';
import { statisticsModel } from './model.js';

const SKILL_FIELDS = [
  'user_id',
  'debate_id',
  'evaluation_id',
  'skill',
  'score',
  'mode',
  'eligible',
  'evaluator_version',
  'scored_at',
];
const DEBATE_FIELDS = ['score_summary', 'counts_in_trends', 'evaluator_version'];
const pick = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field]]));
/** Two documents say the same, whatever order they came in and whether ids are objects or text. */
const plain = (value) => JSON.parse(JSON.stringify(value));
const inOrder = (rows) =>
  rows
    .map((row) => plain(pick(row, SKILL_FIELDS)))
    .sort((a, b) => a.evaluation_id.localeCompare(b.evaluation_id) || a.skill.localeCompare(b.skill));

/**
 * The numbers of one person (PRD 22, DATA-03, ANA-03).
 * @param {{db: any, debates: any, evaluations: any, repairs: any, logger: import('pino').Logger}} dependencies
 */
export function createStatistics({ db, debates, evaluations, repairs, logger }) {
  const Statistics = statisticsModel(db);

  const read = async (userId, session) => ({
    debates: await debates.history(userId, session),
    repairs: await repairs.finished(userId, session),
  });
  const stored = (userId) => Statistics.findOne({ user_id: userId }).lean();

  /** Work it all out again. @param {any} userId @param {import('mongoose').ClientSession} [session] @returns What it was worked out from. */
  async function refresh(userId, session) {
    const rows = await read(userId, session);
    const values = statisticsOf(rows);
    await Statistics.updateOne(
      { user_id: userId },
      { $set: values },
      { upsert: true, session, runValidators: true, setDefaultsOnInsert: true },
    );
    return { ...rows, statistics: values };
  }

  /** What is stored and does not follow from the evaluations. @param {any} userId @returns {Promise<string[]>} */
  async function problems(userId) {
    const [ready, skills, rows, saved] = [
      await evaluations.readyFor(userId),
      await evaluations.allSkills(userId),
      await read(userId),
      await stored(userId),
    ];
    const found = [];
    const derived = ready.map((row) => ({ id: row.debate_id, ...derivedOf(row) }));
    if (!isDeepStrictEqual(inOrder(derived.flatMap((item) => item.skills)), inOrder(skills)))
      found.push('skill_scores');
    const byId = new Map(derived.map((item) => [item.id, plain(item.debate)]));
    const differs = rows.debates.some(
      (debate) => !isDeepStrictEqual(byId.get(debate._id), plain(pick(debate, DEBATE_FIELDS))),
    );
    if (differs) found.push('debates');
    const expected = plain(statisticsOf(rows));
    if (saved ? !isDeepStrictEqual(expected, plain(pick(saved, Object.keys(expected)))) : rows.debates.length > 0) {
      found.push('user_statistics');
    }
    return found;
  }

  return {
    model: Statistics,
    refresh,
    of: stored,
    problems,
    /** ANA-03. Everything from the evaluations, as if nothing else had ever been stored. @param {any} userId */
    rebuild: (userId) =>
      inTransaction(db, async (session) => {
        const ready = await evaluations.readyFor(userId, session);
        const derived = ready.map((row) => ({ id: row.debate_id, ...derivedOf(row) }));
        await evaluations.replaceSkills(
          userId,
          derived.flatMap((item) => item.skills),
          session,
        );
        for (const { id, debate } of derived) await debates.rescore(id, debate, session);
        await refresh(userId, session);
      }),
    /**
     * ANA-03, every night. It tells and repairs nothing: numbers that stop adding up are a bug somebody has to see.
     * @param {string} requestId @returns {Promise<number>} How many people are affected.
     */
    async check(requestId) {
      let affected = 0;
      const people = await evaluations.people();
      for (const userId of people) {
        // A report that is being saved right now looks like a mismatch, so it is asked twice.
        if (!(await problems(userId)).length) continue;
        const kinds = await problems(userId);
        if (!kinds.length) continue;
        affected += 1;
        logger.error({ event: 'analytics.mismatch', user_id: String(userId), kinds, request_id: requestId });
      }
      logger.info({ event: 'analytics.checked', people: people.length, affected, request_id: requestId });
      return affected;
    },
    /** @param {any} userId */
    erase: (userId) => Statistics.deleteOne({ user_id: userId }),
  };
}
