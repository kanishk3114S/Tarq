import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';

const PAGE = 100;
const ID = /^evl_[0-9a-f]{32}$/;
const missing = () => new AppError('NOT_FOUND', "We couldn't find that report.");

/**
 * PRD 26 and REP-04: reports that somebody called unfair. What was said is shown only where the person ticked the box
 * for it, and every look at such a debate is written down.
 * @param {any} dependencies
 */
export function createReviews({ db, evaluations, debates, turns, audit }) {
  const about = (row, debate) => ({
    id: row._id,
    debate_id: row.debate_id,
    mode: debate?.mode ?? null,
    language: debate?.language ?? null,
    evaluator_version: row.evaluator_version,
    reason: row.feedback.reason,
    shared: row.feedback.shared === true,
    at: row.feedback.at.toISOString(),
  });
  async function find(id) {
    const row = ID.test(id) ? await evaluations.get(id) : null;
    if (!row?.needs_review || row.feedback?.fair !== false) throw missing();
    return row;
  }
  const record = (actor, action, row, after, requestId, session) =>
    audit.add(
      {
        actor_id: actor._id,
        action: `review.${action}`,
        target_type: 'evaluation',
        target_id: row._id,
        after,
        request_id: requestId,
      },
      session,
    );

  return {
    async list() {
      const [rows, total] = await Promise.all([evaluations.flagged(PAGE), evaluations.countFlagged()]);
      const found = await debates.many(rows.map((row) => row.debate_id));
      return { total, reviews: rows.map((row) => about(row, found.get(row.debate_id))) };
    },
    /** @param {any} actor @param {string} id @param {string} requestId */
    async read(actor, id, requestId) {
      const row = await find(id);
      // Without the tick it does not exist here, whatever the address says.
      if (row.feedback.shared !== true) throw missing();
      const debate = await debates.get(row.debate_id);
      if (!debate) throw missing();
      await inTransaction(db, (session) => record(actor, 'read', row, null, requestId, session));
      const spoken = await turns.spoken(row.debate_id);
      const { result } = row;
      return {
        ...about(row, debate),
        title: debate.topic.title,
        user_position: debate.user_position,
        overall: result.overall ?? null,
        verdict: result.report?.verdict ?? null,
        criteria: (result.criteria ?? []).map(({ key, name, level, reason }) => ({ key, name, level, reason })),
        turns: spoken.map(({ _id, participant, content }) => ({ id: _id, participant, content })),
      };
    },
    /** @param {any} actor @param {string} id @param {{note: string}} body @param {string} requestId */
    async resolve(actor, id, { note }, requestId) {
      const row = await find(id);
      await inTransaction(db, async (session) => {
        if (!(await evaluations.reviewed(row._id, session))) return;
        await record(actor, 'resolve', row, { note }, requestId, session);
      });
      return this.list();
    },
  };
}
