import { Schema } from 'mongoose';
import { newResourceId } from '../../platform/ids.js';

const KEEP_DAYS = 400;
const amount = { type: Number, default: null, min: 0 };

/** PRD 40.4. What a call cost, with a reference that means nothing once the person is gone. Never what was said. */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    /** One paid piece of work and its attempt, so a repeated job cannot count twice. */
    key: { type: String, required: true },
    user_ref: { type: String, required: true },
    debate_id: { type: String, default: null },
    turn_id: { type: String, default: null },
    service: { type: String, enum: ['stt', 'llm', 'tts'], required: true },
    purpose: {
      type: String,
      enum: ['transcript', 'evaluation', 'opponent', 'discussion', 'repair', 'voice'],
      required: true,
    },
    provider: { type: String, default: null },
    model: { type: String, default: null },
    units: {
      type: new Schema(
        { seconds: amount, input_tokens: amount, output_tokens: amount, characters: amount },
        { _id: false, strict: 'throw' },
      ),
      default: () => ({}),
    },
    calls: { type: Number, default: 0, min: 0 },
    cost_micros: amount,
    currency: { type: String, default: 'USD' },
    status: { type: String, enum: ['started', 'succeeded', 'failed'], default: 'started' },
    latency_ms: amount,
  },
  {
    collection: 'usage_events',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ user_ref: 1, created_at: 1 }, { name: 'by_person' });
schema.index({ key: 1 }, { unique: true, name: 'key' });
schema.index({ debate_id: 1 }, { name: 'by_debate' });
schema.index({ created_at: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60, name: 'retention' });

/** The key is made of the id of a turn or a report, so it goes too. */
const unlinked = (more = {}) => [{ $set: { ...more, debate_id: null, turn_id: null, key: '$_id' } }];

/** @param {import('mongoose').Connection} connection */
export function createUsage(connection) {
  const Usage = connection.model('UsageEvent', schema);
  const sums = {
    micros: { $sum: '$cost_micros' },
    calls: { $sum: { $max: ['$calls', 1] } },
    /** Paid for, but nobody told us how much (COST-02). */
    unpriced: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$cost_micros', null] }, null] }, 1, 0] } },
  };
  const from = (since) => ({ $match: { created_at: { $gte: since } } });
  const finish = (key, status, changes = {}) =>
    Usage.updateOne({ key }, { $set: { ...changes, status } }, { runValidators: true });
  return {
    model: Usage,
    /** JOB-04: written before the call that costs money. @param {object} event */
    start: ({ key, ...event }) =>
      Usage.updateOne(
        { key },
        { $setOnInsert: { _id: newResourceId('use'), key, ...event }, $set: { status: 'started' } },
        { upsert: true, runValidators: true },
      ),
    /** @param {string} key @param {{provider?: string, model?: string, units?: object, calls?: number, cost_usd?: number | null, latency_ms?: number}} used */
    succeed: (key, { cost_usd: cost, ...used }) =>
      finish(key, 'succeeded', {
        ...used,
        cost_micros: cost === null || cost === undefined ? null : Math.round(cost * 1e6),
      }),
    /** @param {string} key */
    fail: (key) => finish(key, 'failed'),
    /** @param {Date} since */
    total: async (since) =>
      (await Usage.aggregate([from(since), { $group: { _id: null, ...sums } }]))[0] ?? {
        micros: 0,
        calls: 0,
        unpriced: 0,
      },
    /** @param {Date} since */
    byProvider: (since) =>
      Usage.aggregate([from(since), { $group: { _id: '$provider', ...sums } }, { $sort: { micros: -1, _id: 1 } }]),
    /** What belongs to no debate any more is `null`. @param {Date} since */
    byMode: (since) =>
      Usage.aggregate([
        from(since),
        {
          $lookup: {
            from: 'debates',
            localField: 'debate_id',
            foreignField: '_id',
            as: 'debate',
            pipeline: [{ $project: { mode: 1 } }],
          },
        },
        { $group: { _id: { $first: '$debate.mode' }, ...sums } },
        { $sort: { micros: -1, _id: 1 } },
      ]),
    /** What each person cost, smallest first, and nobody's name. @param {Date} since @returns {Promise<number[]>} */
    perPerson: async (since) =>
      (
        await Usage.aggregate([
          { $match: { created_at: { $gte: since }, user_ref: { $ne: 'erased' } } },
          { $group: { _id: '$user_ref', micros: { $sum: '$cost_micros' } } },
          { $sort: { micros: 1 } },
        ])
      ).map(({ micros }) => micros),
    /** @param {string} debateId */
    ofDebate: async (debateId) =>
      (
        await Usage.aggregate([
          { $match: { debate_id: debateId } },
          { $group: { _id: null, micros: { $sum: '$cost_micros' } } },
        ])
      )[0]?.micros ?? 0,
    /** One person, by what the calls were for. @param {string} ref @param {Date} since */
    ofPerson: (ref, since) =>
      Usage.aggregate([
        { $match: { user_ref: ref, created_at: { $gte: since } } },
        { $group: { _id: '$purpose', ...sums } },
        { $sort: { _id: 1 } },
      ]),
    /** The record of money stays, the link to what was said goes. @param {string} debateId */
    unlink: (debateId) => Usage.updateMany({ debate_id: debateId }, unlinked(), { updatePipeline: true }),
    /** @param {string} ref */
    forget: (ref) => Usage.updateMany({ user_ref: ref }, unlinked({ user_ref: 'erased' }), { updatePipeline: true }),
  };
}
