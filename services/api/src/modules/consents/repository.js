import { Schema } from 'mongoose';

const refuse = () => {
  throw new Error('Consents are only ever added');
};

/** PRD 40.1. Append-only: the newest row of a purpose is the one that counts. */
const schema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    purpose: { type: String, enum: ['terms', 'privacy', 'audio_retention', 'improvement'], required: true },
    granted: { type: Boolean, required: true },
    document_version: { type: String, required: true },
    source: { type: String, enum: ['registration', 'settings'], required: true },
  },
  {
    collection: 'consents',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: false },
  },
);
schema.index({ user_id: 1, purpose: 1, created_at: -1 }, { name: 'by_user' });
schema.pre(['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace'], refuse);

/** @param {import('mongoose').Connection} connection */
export function createConsentRepository(connection) {
  const Consent = connection.model('Consent', schema);
  return {
    model: Consent,
    /** @param {{user_id: any, purpose: string, granted: boolean, document_version: string, source: string}[]} rows @param {import('mongoose').ClientSession} session */
    add: (rows, session) => Consent.create(rows, { session, ordered: true }),
    /** @param {any} userId */
    list: (userId) => Consent.find({ user_id: userId }).sort({ created_at: 1 }).lean(),
    /** @param {any} userId @param {string} purpose */
    newest: (userId, purpose) => Consent.findOne({ user_id: userId, purpose }).sort({ created_at: -1, _id: -1 }).lean(),
    /** Only when the whole account goes. @param {any} userId */
    erase: (userId) => Consent.deleteMany({ user_id: userId }),
  };
}
