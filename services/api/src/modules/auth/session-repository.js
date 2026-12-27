import mongoose from 'mongoose';
import { sessionModel } from './session-model.js';

const { trusted } = mongoose;

/** @param {import('mongoose').Connection} connection */
export function createSessionRepository(connection) {
  const Session = sessionModel(connection);
  const live = () => ({ revoked_at: null, expires_at: trusted({ $gt: new Date() }) });
  const ended = (reason) => ({ revoked_at: new Date(), revoke_reason: reason });
  return {
    model: Session,
    /** @param {object} session @param {import('mongoose').ClientSession} [transaction] */
    create: async (session, transaction) => (await Session.create([session], { session: transaction }))[0].toObject(),
    /** @param {string} id @param {string} userId */
    findLive: (id, userId) => Session.findOne({ _id: id, user_id: userId, ...live() }).lean(),
    /** @param {string} family */
    findFamily: (family) => Session.findOne({ family_id: family }).lean(),
    /** Exchange a token once. Of two requests with the same token, one gets null. @param {string} hash @param {(session: any) => object} next */
    async rotate(hash, next) {
      const current = await Session.findOne({ token_hash: hash, ...live() }).lean();
      if (!current) return null;
      return Session.findOneAndUpdate({ _id: current._id, token_hash: hash, revoked_at: null }, next(current), {
        returnDocument: 'after',
      }).lean();
    },
    /** @param {any} id */
    stepUp: (id) =>
      Session.findOneAndUpdate(
        { _id: id, ...live() },
        { stepped_up_at: new Date() },
        { returnDocument: 'after' },
      ).lean(),
    /** @param {any} userId */
    listLive: (userId) =>
      Session.find({ user_id: userId, ...live() })
        .sort({ last_used_at: -1 })
        .limit(100)
        .lean(),
    /** Has this person used this kind of device before? @param {any} userId @param {string} device */
    knows: async (userId, device) => (await Session.exists({ user_id: userId, device })) !== null,
    hasAny: async (userId) => (await Session.exists({ user_id: userId })) !== null,
    /** @returns {Promise<boolean>} False when it had already ended. @param {object} filter @param {string} reason @param {import('mongoose').ClientSession} [session] */
    end: async (filter, reason, session) =>
      (await Session.updateOne({ ...filter, revoked_at: null }, ended(reason), { session })).modifiedCount === 1,
    /** @param {any} userId @param {string} reason @param {{except?: any, session?: import('mongoose').ClientSession}} [options] */
    endAll: (userId, reason, { except, session } = {}) =>
      Session.updateMany(
        { user_id: userId, revoked_at: null, ...(except ? { _id: trusted({ $ne: except }) } : {}) },
        ended(reason),
        { session },
      ),
    /** @param {any} userId */
    erase: (userId) => Session.deleteMany({ user_id: userId }),
  };
}
