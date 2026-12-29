import mongoose from 'mongoose';
import { newResourceId } from '../../platform/ids.js';
import { debateModels } from './model.js';

const { trusted } = mongoose;
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const range = (from, to) => ({ ...(from === undefined ? {} : { $gte: from }), ...(to === undefined ? {} : to) });
const HISTORY =
  'mode score_summary completed_at evaluator_version counts_in_trends user_speaking_ms user_position language topic ' +
  'attempt_group_id attempt_number practice_day practiced_at daily_date';

/**
 * DATA-02: whatever a person asks for is looked up with their id. Only the sweeper works without one.
 * @param {import('mongoose').Connection} connection
 */
export function createDebateRepository(connection) {
  const { Debate, Turn, Event } = debateModels(connection);
  const after = { returnDocument: 'after', runValidators: true };
  const alive = { deleted_at: null };

  return {
    models: [Debate, Turn, Event],
    /** @param {object} debate @param {import('mongoose').ClientSession} session */
    create: async (debate, session) => (await Debate.create([debate], { session }))[0].toObject(),
    /** @param {any} userId @param {string} id */
    find: (userId, id) => Debate.findOne({ _id: id, user_id: userId, ...alive }).lean(),
    /** For workers, which act for the system. @param {string} id */
    get: (id) => Debate.findOne({ _id: id, ...alive }).lean(),
    /** Everything but the state. @param {string} id @param {object} changes @param {import('mongoose').ClientSession} [session] */
    touch: (id, changes, session) =>
      Debate.findOneAndUpdate(
        { _id: id, ...alive },
        { $set: { last_activity_at: new Date(), ...changes } },
        { ...after, session },
      ).lean(),
    /** First in a transaction that changes `live_state`: two at once then go one after the other. @param {string} id @param {import('mongoose').ClientSession} session */
    lock(id, session) {
      return this.touch(id, {}, session);
    },
    /** Tokens of a discussion, for its budget (CTX-02). @param {string} id @param {number} tokens */
    spend: (id, tokens) => Debate.updateOne({ _id: id, ...alive }, { $inc: { 'live_state.spent_tokens': tokens } }),
    /** Somebody is still in the room (LIFE-02). @param {string} id */
    beat: (id) => Debate.updateOne({ _id: id, status: 'active' }, { $set: { last_activity_at: new Date() } }),
    /** A debate that was argued from the other side is gone. @param {string} id */
    forgetSwitch: (id) => Debate.updateMany({ switched_from: id }, { $set: { switched_from: null } }),
    /** @param {any} userId @param {string} groupId */
    attemptsOf: (userId, groupId) =>
      Debate.find({ user_id: userId, attempt_group_id: groupId, status: 'completed', ...alive })
        .limit(50)
        .lean(),
    /** Every debate with a score, newest first: all that statistics and progress are made of. @param {any} userId @param {import('mongoose').ClientSession} [session] */
    history: (userId, session) =>
      Debate.find({ user_id: userId, status: 'completed', 'score_summary.total': trusted({ $gte: 0 }), ...alive })
        .select(HISTORY)
        .sort({ completed_at: -1, _id: -1 })
        .session(session ?? null)
        .lean(),
    /** @param {any} userId @param {string[]} ids */
    finishedAmong: (userId, ids) =>
      Debate.find({ _id: trusted({ $in: ids }), user_id: userId, ended_at: trusted({ $ne: null }), ...alive })
        .select('topic.title mode language ended_at')
        .sort({ ended_at: -1, _id: -1 })
        .lean(),
    /** Whoever got a score since then. @param {Date} since */
    activeSince: (since) =>
      Debate.distinct('user_id', {
        completed_at: trusted({ $gte: since }),
        'score_summary.total': trusted({ $gte: 0 }),
        ...alive,
      }),
    /** ANA-03. @param {string} id @param {{score_summary: object, counts_in_trends: boolean, evaluator_version: string}} values @param {import('mongoose').ClientSession} session */
    rescore: (id, values, session) =>
      Debate.updateOne({ _id: id }, { $set: values }, { session, runValidators: true, timestamps: false }),
    /** @param {any} userId @param {string} date */
    dailyDone: (userId, date) =>
      Debate.findOne({
        user_id: userId,
        daily_date: date,
        status: 'completed',
        'score_summary.total': trusted({ $gte: 0 }),
        ...alive,
      })
        .select('_id')
        .lean(),
    /** Debates whose memory Python keeps. @param {any} userId */
    threads: (userId) =>
      Debate.distinct('_id', {
        user_id: userId,
        mode: trusted({ $in: ['duo', 'group'] }),
        started_at: trusted({ $ne: null }),
      }),

    /** LIFE-01. Null when somebody else moved it first. @param {{id: string, userId: any, from: string, version: number, to: string, changes: object}} move @param {import('mongoose').ClientSession} session */
    move: ({ id, userId, from, version, to, changes }, session) =>
      Debate.findOneAndUpdate(
        { _id: id, user_id: userId, status: from, version, ...alive },
        { $set: { ...changes, status: to }, $inc: { version: 1 } },
        { ...after, session },
      ).lean(),
    /** @param {any} userId @param {string} id @param {number} version @param {object} changes */
    changeDraft: (userId, id, version, changes) =>
      Debate.findOneAndUpdate(
        { _id: id, user_id: userId, status: 'draft', version, ...alive },
        { $set: changes, $inc: { version: 1 } },
        after,
      ).lean(),
    /** @param {object} event @param {import('mongoose').ClientSession} session */
    addEvent: (event, session) => Event.create([event], { session }),
    /** @param {string} id */
    events: (id) => Event.find({ debate_id: id }).sort({ created_at: 1, _id: 1 }).limit(200).lean(),

    /** @param {any} userId @param {string} status */
    /** Ids to debates, hidden ones included. @param {string[]} ids */
    many: async (ids) =>
      new Map((await Debate.find({ _id: trusted({ $in: ids }) }).lean()).map((debate) => [debate._id, debate])),
    /** Numbers for support. @param {any} userId @param {Date} since */
    countByMode: (userId, since) =>
      Debate.aggregate([
        { $match: { user_id: userId, started_at: { $gte: since } } },
        { $group: { _id: '$mode', count: { $sum: 1 } } },
      ]),
    count: (userId, status) => Debate.countDocuments({ user_id: userId, status, ...alive }),
    /** @param {any} userId */
    findActive: (userId) => Debate.findOne({ user_id: userId, status: 'active', ...alive }).lean(),
    /** @param {any} userId @param {string[]} statuses */
    newestOf: (userId, statuses) =>
      Debate.findOne({ user_id: userId, status: trusted({ $in: statuses }), ...alive })
        .sort({ last_activity_at: -1 })
        .lean(),
    /** @param {any} userId @param {string} mode */
    lastOfMode: (userId, mode) =>
      Debate.findOne({ user_id: userId, mode, ...alive })
        .sort({ created_at: -1 })
        .lean(),
    /** @param {any} userId @param {Date} since */
    recentTopicIds: (userId, since) =>
      Debate.distinct('topic.topic_id', {
        user_id: userId,
        started_at: trusted({ $gte: since }),
        'topic.topic_id': trusted({ $ne: null }),
      }),
    /** @param {any} userId @param {string} groupId */
    attempts: (userId, groupId) => Debate.countDocuments({ user_id: userId, attempt_group_id: groupId }),

    /** HIST-02. @param {any} userId @param {any} filter */
    list: (userId, { mode, status, category, from, to, q, scoreMin, scoreMax, after: position, limit }) =>
      Debate.find({
        user_id: userId,
        ...alive,
        status: status ?? trusted({ $ne: 'expired' }),
        ...(mode ? { mode } : {}),
        ...(category ? { 'topic.category': category } : {}),
        ...(from || to ? { created_at: trusted(range(from, to && { $lt: to })) } : {}),
        ...(q ? { 'topic.title': trusted({ $regex: escaped(q), $options: 'i' }) } : {}),
        ...(scoreMin === undefined && scoreMax === undefined
          ? {}
          : {
              'score_summary.total': trusted(range(scoreMin, scoreMax === undefined ? undefined : { $lte: scoreMax })),
            }),
        ...(position
          ? {
              $or: [
                { created_at: trusted({ $lt: position.at }) },
                { created_at: position.at, _id: trusted({ $lt: position.id }) },
              ],
            }
          : {}),
      })
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean(),
    /** @param {any} userId */
    modesTried: (userId) => Debate.distinct('mode', { user_id: userId, started_at: trusted({ $ne: null }), ...alive }),

    /**
     * TURN-05. The number comes from the debate, in the same transaction, so no two turns share one.
     * @param {any} userId @param {string} debateId @param {object} fields @param {import('mongoose').ClientSession} session
     */
    async addTurn(userId, debateId, fields, session) {
      const debate = await Debate.findOneAndUpdate(
        { _id: debateId, user_id: userId, status: 'active', ...alive },
        { $inc: { next_sequence: 1 }, $set: { last_activity_at: new Date() } },
        { session, returnDocument: 'before' },
      ).lean();
      if (!debate) return null;
      const row = { _id: newResourceId('trn'), ...fields, debate_id: debateId, user_id: userId };
      return (await Turn.create([{ ...row, sequence_number: debate.next_sequence }], { session }))[0].toObject();
    },
    /** @param {any} userId @param {string} debateId @param {number} afterNumber @param {number} limit */
    turns: (userId, debateId, afterNumber, limit) =>
      Turn.find({ user_id: userId, debate_id: debateId, sequence_number: trusted({ $gt: afterNumber }) })
        .sort({ sequence_number: 1 })
        .limit(limit)
        .lean(),
    /** @param {any} userId @param {string} id @param {string[]} not @param {Date} at */
    hide: (userId, id, not, at) =>
      Debate.findOneAndUpdate(
        { _id: id, user_id: userId, status: trusted({ $nin: not }), ...alive },
        { $set: { deleted_at: at } },
        after,
      ).lean(),
    /** @param {any} userId @param {string} id @param {Date} since */
    unhide: (userId, id, since) =>
      Debate.findOneAndUpdate(
        { _id: id, user_id: userId, deleted_at: trusted({ $gte: since }) },
        { $set: { deleted_at: null } },
        after,
      ).lean(),

    /** Discussions that run right now. @param {number} limit */
    discussions: (limit) =>
      Debate.find({ status: 'active', mode: 'group', ...alive })
        .limit(limit)
        .lean(),
    /** For the sweeper. @param {string} status @param {Date} before @param {number} limit */
    idle: (status, before, limit) =>
      Debate.find({ status, last_activity_at: trusted({ $lt: before }), ...alive })
        .limit(limit)
        .lean(),
    /** @param {Date} before @param {number} limit */
    hidden: (before, limit) =>
      Debate.find({ deleted_at: trusted({ $lt: before }) })
        .select('_id mode started_at')
        .limit(limit)
        .lean(),
    /** The debate goes last, so a crash in between is picked up again. @param {string} id */
    async remove(id) {
      await Turn.deleteMany({ debate_id: id });
      await Event.deleteMany({ debate_id: id });
      await Debate.deleteOne({ _id: id });
    },
    /** @param {any} userId */
    async erase(userId) {
      const ids = await Debate.distinct('_id', { user_id: userId });
      await Turn.deleteMany({ user_id: userId });
      await Event.deleteMany({ debate_id: trusted({ $in: ids }) });
      await Debate.deleteMany({ user_id: userId });
    },
  };
}
