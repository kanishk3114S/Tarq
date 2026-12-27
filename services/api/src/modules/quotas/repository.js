import mongoose, { Schema } from 'mongoose';

const { trusted } = mongoose;
const KEEP_DAYS = 40;
export const KINDS = ['solo', 'duo', 'group', 'topic_checks', 'repairs'];
const counts = Object.fromEntries(KINDS.map((kind) => [kind, { type: Number, default: 0, min: 0 }]));

/** One document per person and day (PRD 40.2). */
const schema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    day: { type: String, required: true },
    counts: { type: new Schema(counts, { _id: false, strict: 'throw' }), default: () => ({}) },
    expires_at: { type: Date, required: true },
  },
  { collection: 'quota_counters', versionKey: false, strict: 'throw', timestamps: false },
);
schema.index({ user_id: 1, day: 1 }, { unique: true, name: 'by_day' });
schema.index({ expires_at: 1 }, { expireAfterSeconds: 0, name: 'expiry' });

/** @param {import('mongoose').Connection} connection */
export function createQuotaRepository(connection) {
  const Counter = connection.model('QuotaCounter', schema);
  const create = (row) =>
    Counter.updateOne(
      { user_id: row.user_id, day: row.day },
      { $setOnInsert: { counts: Object.fromEntries(KINDS.map((kind) => [kind, 0])), expires_at: row.expires_at } },
      { upsert: true },
    );
  return {
    model: Counter,
    /** Make today's document before a transaction needs it. @param {any} userId @param {string} day */
    async open(userId, day) {
      const row = { user_id: userId, day, expires_at: new Date(Date.parse(day) + KEEP_DAYS * 86_400_000) };
      try {
        await create(row);
      } catch (error) {
        // Two requests made it at the same moment. One of them did.
        if (error?.code !== 11000) throw error;
      }
    },
    /** Compare and count in one step (COST-01). @returns {Promise<boolean>} False when nothing is left. @param {any} userId @param {string} day @param {string} kind @param {number} limit @param {import('mongoose').ClientSession} [session] */
    take: async (userId, day, kind, limit, session) =>
      (
        await Counter.updateOne(
          { user_id: userId, day, [`counts.${kind}`]: trusted({ $lt: limit }) },
          { $inc: { [`counts.${kind}`]: 1 } },
          { session },
        )
      ).modifiedCount === 1,
    /** @param {any} userId @param {string} day @param {string} kind @param {import('mongoose').ClientSession} [session] */
    giveBack: (userId, day, kind, session) =>
      Counter.updateOne(
        { user_id: userId, day, [`counts.${kind}`]: trusted({ $gt: 0 }) },
        { $inc: { [`counts.${kind}`]: -1 } },
        { session },
      ),
    /** @param {any} userId @param {string} day */
    find: (userId, day) => Counter.findOne({ user_id: userId, day }).lean(),
    /** @param {any} userId */
    erase: (userId) => Counter.deleteMany({ user_id: userId }),
  };
}
