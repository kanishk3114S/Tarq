import { Schema } from 'mongoose';

const KEEP_SECONDS = 400 * 24 * 60 * 60;
const refuse = () => {
  throw new Error('The audit log is only ever added to');
};

/** ADMIN-01: who, what, target, before, after, when, request id. */
const schema = new Schema(
  {
    actor_id: { type: Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    target_type: { type: String, required: true },
    target_id: { type: String, required: true },
    before: { type: Object, default: null },
    after: { type: Object, default: null },
    request_id: { type: String, required: true },
  },
  {
    collection: 'audit_logs',
    versionKey: false,
    strict: 'throw',
    minimize: false,
    timestamps: { createdAt: 'created_at', updatedAt: false },
  },
);
schema.index({ target_type: 1, target_id: 1, created_at: -1 }, { name: 'by_target' });
schema.index({ actor_id: 1, created_at: -1 }, { name: 'by_actor' });
schema.index({ created_at: 1 }, { expireAfterSeconds: KEEP_SECONDS, name: 'retention' });
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'], refuse);
schema.pre(['deleteOne', 'deleteMany', 'findOneAndDelete'], refuse);

/** @param {import('mongoose').Connection} connection */
export function createAuditRepository(connection) {
  const Entry = connection.model('AuditLog', schema);
  return {
    model: Entry,
    /** In the same transaction as the change it describes. @param {object} entry @param {import('mongoose').ClientSession} session */
    add: (entry, session) => Entry.create([entry], { session }),
  };
}
