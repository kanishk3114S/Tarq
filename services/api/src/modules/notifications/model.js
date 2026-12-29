import { Schema } from 'mongoose';
import { TYPES } from './rules.js';

const KEEP_DAYS = 90;
const schema = new Schema(
  {
    _id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, required: true },
    type: { type: String, enum: TYPES, required: true },
    /** What it is about: a debate, a day, a week or a sign-in. The same thing is told once (NOTIF-03). */
    entity_id: { type: String, required: true, maxlength: 60 },
    debate_id: { type: String },
    /** A topic or the name of a device. Never what was said and never a score. */
    title: { type: String, default: null, maxlength: 200 },
    count: { type: Number, default: null, min: 0 },
    /** False when only the email is wanted. */
    in_app: { type: Boolean, default: true },
    read_at: { type: Date, default: null },
    /** When the email may leave: at once, or after the quiet hours. Null when none is wanted, or it has left. */
    email_at: { type: Date, default: null },
  },
  {
    collection: 'notifications',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: false },
  },
);
schema.index({ user_id: 1, created_at: -1 }, { name: 'newest' });
schema.index({ user_id: 1, type: 1, entity_id: 1 }, { unique: true, name: 'once_per_entity' });
schema.index({ debate_id: 1 }, { sparse: true, name: 'by_debate' });
schema.index({ email_at: 1 }, { partialFilterExpression: { email_at: { $type: 'date' } }, name: 'email_due' });
schema.index({ created_at: 1 }, { expireAfterSeconds: KEEP_DAYS * 24 * 60 * 60, name: 'retention' });

/** @param {import('mongoose').Connection} connection */
export const notificationModel = (connection) => connection.model('Notification', schema);
