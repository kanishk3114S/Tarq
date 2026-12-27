import { Schema } from 'mongoose';
import { DIFFICULTIES } from '../users/model.js';

export const CATEGORIES = [
  'technology',
  'education',
  'society',
  'science',
  'business',
  'ethics',
  'environment',
  'public_policy',
  'sports',
  'philosophy',
];

const nested = (fields) => new Schema(fields, { _id: false, strict: 'throw' });
/** `hi-Latn` is Hindi in Latin letters. Only English is certain to be there. */
const byLanguage = (type) => nested({ en: { type, required: true }, hi: { type }, 'hi-Latn': { type } });

/** PRD 17.1 and 40.2. */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    schema_version: { type: Number, default: 1 },
    slug: { type: String, required: true },
    titles: { type: byLanguage(String), required: true },
    background: { type: byLanguage(String), required: true },
    starters: { type: byLanguage(nested({ for: String, against: String })), required: true },
    category: { type: String, enum: CATEGORIES, required: true },
    difficulty: { type: String, enum: DIFFICULTIES, required: true },
    sensitivity: { type: String, enum: ['standard', 'careful'], required: true },
    evidence_pack: {
      type: [nested({ fact: String, source: String, url: String, publisher: String, checked_at: Date })],
      default: [],
    },
    status: { type: String, enum: ['draft', 'active', 'retired'], required: true },
    version: { type: Number, default: 1 },
    source: { type: String, enum: ['starter', 'editor'], required: true },
    /** True until a native speaker has read the Hindi and Hinglish titles (TOPIC-06). */
    needs_native_review: { type: Boolean, default: true },
    /** The person who checked that both sides are fair (TOPIC-02). Never filled in by a program. */
    reviewed_by: { type: Schema.Types.ObjectId, default: null },
    reviewed_at: { type: Date, default: null },
  },
  {
    collection: 'topics',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ slug: 1 }, { unique: true, name: 'slug' });
schema.index({ status: 1, category: 1, difficulty: 1 }, { name: 'catalogue' });

/** @param {import('mongoose').Connection} connection */
export const topicModel = (connection) => connection.model('Topic', schema);
