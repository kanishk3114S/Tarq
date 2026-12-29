import mongoose from 'mongoose';
import { newResourceId } from '../../platform/ids.js';
import { SKILLS, evaluationModels } from './model.js';

const { trusted } = mongoose;

/** @param {import('mongoose').Connection} connection */
export function createEvaluationRepository(connection) {
  const { Evaluation, Skill, Version } = evaluationModels(connection);
  const after = { returnDocument: 'after', runValidators: true };
  return {
    models: [Evaluation, Skill, Version],
    /** @param {object} row @param {import('mongoose').ClientSession} session */
    create: async (row, session) =>
      (await Evaluation.create([{ ...row, _id: newResourceId('evl') }], { session }))[0].toObject(),
    /** @param {string} id */
    get: (id) => Evaluation.findById(id).lean(),
    /** @param {string} debateId */
    ofDebate: (debateId) => Evaluation.findOne({ debate_id: debateId }).sort({ created_at: -1 }).lean(),
    /** Only while it is in the state we read. @param {string} id @param {string} from @param {object} update @param {import('mongoose').ClientSession} [session] */
    update: (id, from, update, session) =>
      Evaluation.findOneAndUpdate({ _id: id, status: from }, update, { ...after, session }).lean(),
    /** @param {string} id @param {object} feedback @param {boolean} review */
    feedback: (id, feedback, review) =>
      Evaluation.findOneAndUpdate({ _id: id }, { $set: { feedback, needs_review: review } }, after).lean(),
    /** @param {Date} now @param {number} limit */
    due: (now, limit) =>
      Evaluation.find({ status: 'failed', next_retry_at: trusted({ $lte: now }) })
        .limit(limit)
        .lean(),
    /** @param {string[]} debateIds */
    readyOf: (debateIds) => Evaluation.find({ debate_id: trusted({ $in: debateIds }), status: 'ready' }).lean(),

    /** Newest first. @param {any} userId @param {import('mongoose').ClientSession} [session] */
    readyFor: (userId, session) =>
      Evaluation.find({ user_id: userId, status: 'ready' })
        .sort({ completed_at: -1 })
        .session(session ?? null)
        .lean(),
    /** @param {any} userId @param {number} limit */
    newestReady: (userId, limit) =>
      Evaluation.find({ user_id: userId, status: 'ready' }).sort({ completed_at: -1 }).limit(limit).lean(),
    /** Everybody who has a report. */
    people: () => Evaluation.distinct('user_id', { status: 'ready' }),
    /** @param {string} id */
    opened: (id) => Evaluation.updateOne({ _id: id, opened_at: null }, { $set: { opened_at: new Date() } }),
    /** The newest report nobody has looked at yet. @param {any} userId */
    unopened: (userId) =>
      Evaluation.findOne({ user_id: userId, status: 'ready', opened_at: null }).sort({ completed_at: -1 }).lean(),

    /** @param {any} userId */
    allSkills: (userId) => Skill.find({ user_id: userId }).lean(),
    /** @param {any} userId @param {object[]} rows @param {import('mongoose').ClientSession} session */
    async replaceSkills(userId, rows, session) {
      await Skill.deleteMany({ user_id: userId }, { session });
      if (rows.length) await Skill.create(rows, { session, ordered: true });
    },
    /** @param {object[]} rows @param {import('mongoose').ClientSession} session */
    addSkills: (rows, session) => Skill.create(rows, { session, ordered: true }),
    /** Newest first, at most `each` per skill. @param {any} userId @param {number} each */
    skills: async (userId, each) =>
      Object.fromEntries(
        await Promise.all(
          SKILLS.map(async (skill) => [
            skill,
            await Skill.find({ user_id: userId, skill, eligible: true }).sort({ scored_at: -1 }).limit(each).lean(),
          ]),
        ),
      ),

    /** The first time a version is seen it is a draft with the smallest band allowed. @param {object} row @param {import('mongoose').ClientSession} [session] */
    async rememberVersion({ _id: id, ...row }, session) {
      await Version.updateOne({ _id: id }, { $setOnInsert: row }, { upsert: true, session, runValidators: true });
    },
    /** @param {string} id */
    version: (id) => Version.findById(id).lean(),
    /** The debate it compares with is gone, and so are the words that came from it. @param {string} debateId */
    forgetSource: (debateId) => Evaluation.updateMany({ 'fairness.debate_id': debateId }, { $set: { fairness: null } }),
    /** @param {object} where */
    async erase(where) {
      await Skill.deleteMany(where);
      await Evaluation.deleteMany(where);
    },
  };
}
