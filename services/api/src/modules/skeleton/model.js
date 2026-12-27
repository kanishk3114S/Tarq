import { Schema } from 'mongoose';

const schema = new Schema(
  {
    _id: { type: String, required: true },
    status: { type: String, enum: ['queued', 'running', 'completed', 'failed'], required: true },
    pace: { type: String, enum: ['normal', 'slow'], required: true },
    sentences: [
      new Schema({ index: { type: Number, required: true }, text: { type: String, required: true } }, { _id: false }),
    ],
    error_code: { type: String, default: null },
    attempts: { type: Number, default: 0 },
    expires_at: { type: Date, required: true },
  },
  {
    collection: 'skeleton_jobs',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ expires_at: 1 }, { expireAfterSeconds: 0, name: 'expiry' });
schema.index({ status: 1, updated_at: 1 }, { name: 'sweep' });

/** @param {import('mongoose').Connection} connection */
export const skeletonModel = (connection) => connection.model('SkeletonJob', schema);
