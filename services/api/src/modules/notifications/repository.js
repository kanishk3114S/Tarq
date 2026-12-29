import mongoose from 'mongoose';
import { newResourceId } from '../../platform/ids.js';
import { notificationModel } from './model.js';

const { trusted } = mongoose;
const LIMIT = 50;
/** Rows from before the switches have no `in_app`, and all of them were for the app. */
const shown = (userId) => ({ user_id: userId, in_app: trusted({ $ne: false }) });

/** @param {import('mongoose').Connection} connection */
export function createNotificationRepository(connection) {
  const Notification = notificationModel(connection);
  const now = () => ({ $set: { read_at: new Date() } });
  return {
    model: Notification,
    /** NOTIF-03. Nothing changes when it was told before. @param {any} row @param {import('mongoose').ClientSession} [session] */
    async add({ user_id: userId, type, entity_id: entity, ...row }, session) {
      const answer = await Notification.updateOne(
        { user_id: userId, type, entity_id: entity },
        { $setOnInsert: { _id: newResourceId('ntf'), read_at: null, ...row } },
        { upsert: true, session, runValidators: true, setDefaultsOnInsert: true },
      );
      return answer.upsertedCount === 1;
    },
    /** @param {any} userId */
    newest: (userId) => Notification.find(shown(userId)).sort({ created_at: -1 }).limit(LIMIT).lean(),
    /** @param {any} userId */
    unread: (userId) => Notification.countDocuments({ ...shown(userId), read_at: null }),
    /** @param {any} userId @param {string[] | null} ids Null for all of them. */
    read: (userId, ids) =>
      Notification.updateMany(
        { user_id: userId, read_at: null, ...(ids ? { _id: trusted({ $in: ids }) } : {}) },
        now(),
      ),
    /** Whoever opens the page needs no message about it any more. @param {any} userId @param {string} entity */
    settle: (userId, entity) =>
      Notification.updateMany(
        { user_id: userId, entity_id: entity, read_at: null },
        { $set: { read_at: new Date(), email_at: null } },
      ),
    /** @param {Date} at @param {number} limit */
    emailsDue: (at, limit) =>
      Notification.find({ email_at: trusted({ $lte: at }) })
        .sort({ email_at: 1 })
        .limit(limit)
        .lean(),
    /** Only one worker gets it. @param {string} id @param {Date | null} next @param {import('mongoose').ClientSession} session */
    takeEmail: (id, next, session) =>
      Notification.findOneAndUpdate(
        { _id: id, email_at: trusted({ $ne: null }) },
        { $set: { email_at: next } },
        { session, returnDocument: 'before' },
      ).lean(),
    /** @param {object} where */
    erase: (where) => Notification.deleteMany(where),
  };
}
