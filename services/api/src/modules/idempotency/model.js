import { Schema } from 'mongoose';

const schema = new Schema(
  {
    _id: { type: String, required: true },
    body_hash: { type: String, required: true },
    resource_id: { type: String, required: true },
    expires_at: { type: Date, required: true },
  },
  { collection: 'idempotency_keys', versionKey: false, strict: 'throw' },
);
schema.index({ expires_at: 1 }, { expireAfterSeconds: 0, name: 'expiry' });

/** @param {import('mongoose').Connection} connection */
export const idempotencyModel = (connection) => connection.model('IdempotencyKey', schema);
