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
    /** The record of money stays, the link to what was said goes. @param {string} debateId */
    unlink: (debateId) => Usage.updateMany({ debate_id: debateId }, unlinked(), { updatePipeline: true }),
    /** @param {string} ref */
    forget: (ref) => Usage.updateMany({ user_ref: ref }, unlinked({ user_ref: 'erased' }), { updatePipeline: true }),
  };
}
