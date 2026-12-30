import { derivedOf } from '../statistics/compute.js';
import { inTransaction } from '../../platform/db.js';

const END_REASON = { too_short: 'too_short', too_few_turns: 'too_few_turns' };

/** Everything a finished evaluation changes, or nothing (DATA-03). @param {any} dependencies */
export function createFinisher({
  db,
  evaluations,
  debates,
  users,
  lifecycle,
  notifications,
  statistics,
  practice,
  fairness,
  product,
}) {
  const { limits, rubrics, providers } = product;
  const judge = providers.slots.judge;

  /** In the app and perhaps by email, but not to somebody who is looking at it (PRD 25). */
  async function tell(row, debate, type, session) {
    if (await notifications.isHere(row.user_id, row.debate_id)) return;
    const user = await users.find(row.user_id);
    const { title } = debate.topic;
    if (user)
      await notifications.add(user, { type, entity_id: row.debate_id, debate_id: row.debate_id, title }, session);
  }

  return {
    tell,
    /** @param {any} row @param {any} result @param {string} requestId */
    async finish(row, result, requestId) {
      const status = result.status === 'scored' ? 'ready' : 'not_scored';
      const scored = status === 'ready';
      const now = new Date();
      const debate = await debates.get(row.debate_id);
      if (!debate) return;
      const earlier = scored ? await fairness.earlierOf(debate) : null;
      await evaluations.rememberVersion({
        _id: result.evaluator_version,
        rubric_version: rubrics.version,
        rubric_hash: evaluations.hashOf(rubrics.modes),
        provider: judge.provider,
        model: judge.model,
        noise_band: limits.scoring.noise_band_min_points,
      });
      await inTransaction(db, async (session) => {
        const isBeta = scored && (limits.scoring.beta_languages ?? []).includes(debate.language);
        const saved = await evaluations.update(
          row._id,
          'running',
          {
            $set: {
              status,
              stage: null,
              result,
              beta_language: isBeta,
              evaluator_version: result.evaluator_version,
              completed_at: now,
              ...(earlier && { fairness: { status: 'running', debate_id: earlier.debate_id } }),
            },
          },
          session,
        );
        if (!saved) return;
        if (earlier) await fairness.enqueue(saved, requestId, session);
        const derived = scored ? derivedOf({ ...saved, beta_language: isBeta }) : null;
        if (derived?.skills.length) await evaluations.addSkills(derived.skills, session);
        await lifecycle.transition(
          debate,
          {
            to: 'completed',
            actor: 'system',
            reason: scored ? 'report_ready' : 'no_score',
            requestId,
            changes: {
              end_reason: scored ? 'user_ended' : (END_REASON[result.reason] ?? result.reason),
              ...(derived?.debate ?? {
                score_summary: null,
                counts_in_trends: false,
                evaluator_version: result.evaluator_version,
              }),
            },
          },
          session,
        );
        if (scored) {
          const facts = await statistics.refresh(row.user_id, session);
          await practice.award(row.user_id, facts, row.debate_id, session);
        }
        await tell(row, debate, scored ? 'report_ready' : 'report_not_scored', session);
      });
    },
  };
}
