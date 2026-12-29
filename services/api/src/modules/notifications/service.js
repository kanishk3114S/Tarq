import mongoose, { Schema } from 'mongoose';
import { newResourceId } from '../../platform/ids.js';

const KEEP_DAYS = 90;
const LIMIT = 50;
const { trusted } = mongoose;

const schema = new Schema(
  {
    _id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: ['report_ready', 'report_not_scored', 'report_failed'], required: true },
    debate_id: { type: String, required: true },
    title: { type: String, required: true, maxlength: 200 },
    read_at: { type: Date, default: null },
  },
  {
    collection: 'notifications',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: false },
  },
);
schema.index({ user_id: 1, created_at: -1 }, { name: 'newest' });
schema.index({ debate_id: 1, type: 1 }, { unique: true, name: 'once' });
schema.index({ created_at: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60, name: 'retention' });

/** In the app only. An email needs its own consent (PRD 53.2). @param {import('mongoose').Connection} connection */
export function createNotifications(connection) {
  const Notification = connection.model('Notification', schema);
  return {
    model: Notification,
    /** Once per debate and kind. @param {{user_id: any, type: string, debate_id: string, title: string}} row @param {import('mongoose').ClientSession} session */
    add: ({ debate_id: debate, type, ...row }, session) =>
      Notification.updateOne(
        { debate_id: debate, type },
        { $setOnInsert: { _id: newResourceId('ntf'), ...row }, $set: { read_at: null } },
        { upsert: true, session, runValidators: true },
      ),
    /** @param {any} userId */
    async list(userId) {
      const [rows, unread] = await Promise.all([
        Notification.find({ user_id: userId }).sort({ created_at: -1 }).limit(LIMIT).lean(),
        Notification.countDocuments({ user_id: userId, read_at: null }),
      ]);
      return {
        unread,
        notifications: rows.map((row) => ({
          id: row._id,
          type: row.type,
          debate_id: row.debate_id,
          title: row.title,
          read: row.read_at !== null,
          created_at: row.created_at.toISOString(),
        })),
      };
    },
    /** @param {any} userId @param {string[]} ids */
    async read(userId, ids) {
      await Notification.updateMany(
        { user_id: userId, _id: trusted({ $in: ids }), read_at: null },
        { $set: { read_at: new Date() } },
      );
      return this.list(userId);
    },
    /** @param {object} where */
    erase: (where) => Notification.deleteMany(where),
  };
}
