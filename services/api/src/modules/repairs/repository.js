import mongoose from 'mongoose';
import { newResourceId } from '../../platform/ids.js';
import { repairModel } from './model.js';

const { trusted } = mongoose;

/** @param {import('mongoose').Connection} connection */
export function createRepairRepository(connection) {
  const Repair = repairModel(connection);
  const after = { returnDocument: 'after', runValidators: true };
  return {
    model: Repair,
    /** @param {object} row @param {import('mongoose').ClientSession} session */
    create: async (row, session) =>
      (await Repair.create([{ ...row, _id: row._id ?? newResourceId('rep') }], { session }))[0].toObject(),
    /** @param {string} id */
    get: (id) => Repair.findById(id).lean(),
    /** The next go at the same words, as another job. @param {string} id @param {object} changes @param {import('mongoose').ClientSession} session */
    again: (id, changes, session) =>
      Repair.findOneAndUpdate(
        { _id: id, state: 'failed', retryable: true },
        { $set: changes, $inc: { run: 1 } },
        { ...after, session },
      ).lean(),
    /** @param {string} id @param {import('mongoose').ClientSession} session */
    remove: (id, session) => Repair.deleteOne({ _id: id }, { session }),
    /** @param {any} userId @param {string} debateId */
    ofDebate: (userId, debateId) =>
      Repair.find({ user_id: userId, debate_id: debateId }).sort({ created_at: 1 }).lean(),
    /** Only from a state we expect. @param {string} id @param {string[]} from @param {object} changes @param {import('mongoose').ClientSession} [session] */
    advance: (id, from, changes, session) =>
      Repair.findOneAndUpdate(
        { _id: id, state: trusted({ $in: from }) },
        { $set: changes },
        { ...after, session },
      ).lean(),
    /** @param {any} userId @param {import('mongoose').ClientSession} [session] */
    finished: (userId, session) =>
      Repair.find({ user_id: userId, state: 'done' })
        .select('debate_id level_before level_after practice_day practiced_at')
        .session(session ?? null)
        .lean(),
    /** @param {string[]} states @param {Date} before @param {number} limit */
    stuck: (states, before, limit) =>
      Repair.find({ state: trusted({ $in: states }), updated_at: trusted({ $lt: before }) })
        .limit(limit)
        .lean(),
    /** @param {object} where */
    erase: (where) => Repair.deleteMany(where),
  };
}
