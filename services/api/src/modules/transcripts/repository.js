import { Schema } from 'mongoose';

const segment = new Schema(
  {
    id: { type: String, required: true },
    start_ms: { type: Number, required: true, min: 0 },
    end_ms: { type: Number, required: true, min: 0 },
    text: { type: String, default: '', maxlength: 12_000 },
    confidence: { type: Number, default: null },
  },
  { _id: false, strict: 'throw' },
);
const word = new Schema({ text: String, start_ms: Number, end_ms: Number }, { _id: false, strict: 'throw' });

/** PRD 40.2. `original_text` is written once. */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    schema_version: { type: Number, default: 1 },
    debate_id: { type: String, required: true },
    turn_id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, required: true },
    original_text: { type: String, default: '', immutable: true, maxlength: 20_000 },
    original_segments: { type: [segment], immutable: true },
    words: { type: [word], default: null },
    corrected_text: { type: String, default: null, maxlength: 20_000 },
    corrected_segments: { type: [segment], default: null },
    change_ratio: { type: Number, default: 0, min: 0, max: 1 },
    confidence: { type: Number, default: null },
    detected_language: { type: String, required: true },
    duration_ms: { type: Number, required: true, min: 0 },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    mode: { type: String, required: true },
    is_verbatim: { type: Boolean, required: true },
    /** STT-05. The same sound is never paid for twice. */
    checksum: { type: String, default: null },
  },
  {
    collection: 'transcripts',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ turn_id: 1 }, { unique: true, name: 'by_turn' });
schema.index({ debate_id: 1 }, { name: 'by_debate' });
schema.index({ user_id: 1, created_at: -1 }, { name: 'recent' });
schema.index({ user_id: 1, checksum: 1 }, { name: 'same_sound' });

/** @param {import('mongoose').Connection} connection */
export function createTranscriptRepository(connection) {
  const Transcript = connection.model('Transcript', schema);
  return {
    model: Transcript,
    /** @param {object} row @param {import('mongoose').ClientSession} [session] */
    create: async (row, session) => (await Transcript.create([row], { session }))[0].toObject(),
    /** @param {string} turnId */
    ofTurn: (turnId) => Transcript.findOne({ turn_id: turnId }).lean(),
    /** @param {string} debateId */
    ofDebate: (debateId) => Transcript.find({ debate_id: debateId }).limit(100).lean(),
    /** Newest first. @param {any} userId @param {number} [limit] */
    recentOf: (userId, limit = 200) =>
      Transcript.find({ user_id: userId })
        .select('debate_id turn_id original_segments words duration_ms is_verbatim')
        .sort({ created_at: -1, _id: -1 })
        .limit(limit)
        .lean(),
    /** Only a person's own earlier words: nobody can learn from the cache what others said. @param {any} userId @param {string} checksum */
    sameSound: (userId, checksum) => Transcript.findOne({ user_id: userId, checksum }).lean(),
    /** @param {string} id @param {object} changes @param {import('mongoose').ClientSession} [session] */
    correct: (id, changes, session) =>
      Transcript.findOneAndUpdate(
        { _id: id },
        { $set: changes },
        { returnDocument: 'after', runValidators: true, session },
      ).lean(),
    /** @param {object} where */
    erase: (where) => Transcript.deleteMany(where),
  };
}
