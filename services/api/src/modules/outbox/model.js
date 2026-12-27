import { Schema } from 'mongoose';

const KEEP_SENT_SECONDS = 7 * 24 * 60 * 60;

const schema = new Schema(
  {
    queue: { type: String, required: true },
    name: { type: String, required: true },
    job_id: { type: String, required: true },
    payload: { type: Object, required: true },
    claimed_until: { type: Date, required: true },
    sent_at: { type: Date, default: null },
  },
  {
    collection: 'outbox',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ created_at: 1 }, { partialFilterExpression: { sent_at: null }, name: 'pending' });
schema.index({ sent_at: 1 }, { expireAfterSeconds: KEEP_SENT_SECONDS, name: 'sent_ttl' });

/** @param {import('mongoose').Connection} connection */
export const outboxModel = (connection) => connection.model('Outbox', schema);
