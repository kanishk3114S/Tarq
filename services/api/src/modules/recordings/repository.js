import mongoose, { Schema } from 'mongoose';

const { trusted } = mongoose;

/** PRD 40.2. Only where the sound lies and how long it may stay. */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    schema_version: { type: Number, default: 1 },
    debate_id: { type: String, required: true },
    turn_id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: ['user_original', 'user_playback', 'ai_reply'], required: true },
    object_key: { type: String, required: true },
    mime_type: { type: String, required: true },
    size: { type: Number, required: true, min: 0 },
    duration_ms: { type: Number, default: null, min: 0 },
    checksum: { type: String, default: null },
    status: { type: String, enum: ['pending', 'ready', 'deleting', 'deleted'], default: 'pending' },
    /** What the person allowed when it was made. */
    keep: { type: Boolean, required: true },
    consent_id: { type: String, default: null },
    delete_after: { type: Date, default: null },
  },
  {
    collection: 'recordings',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ status: 1, delete_after: 1 }, { name: 'due' });
schema.index({ debate_id: 1, created_at: 1 }, { name: 'by_debate' });
schema.index({ user_id: 1 }, { name: 'by_user' });
schema.index({ turn_id: 1, kind: 1 }, { unique: true, name: 'one_per_kind' });

/** @param {import('mongoose').Connection} connection */
export function createRecordingRepository(connection) {
  const Recording = connection.model('Recording', schema);
  const after = { returnDocument: 'after', runValidators: true };
  const present = trusted({ $in: ['pending', 'ready'] });
  return {
    model: Recording,
    /** @param {object} row @param {import('mongoose').ClientSession} [session] */
    create: async (row, session) => (await Recording.create([row], { session }))[0].toObject(),
    /** Every sound that should be there. */
    each: () => Recording.find({ status: present }).lean().cursor(),
    /** @param {string} id */
    get: (id) => Recording.findById(id).lean(),
    /** @param {any} userId @param {string} id */
    find: (userId, id) => Recording.findOne({ _id: id, user_id: userId, status: 'ready' }).lean(),
    /** What was said in the debate itself. A repair is listened to once and never played again. @param {any} userId @param {string} debateId */
    list: (userId, debateId) =>
      Recording.find({ user_id: userId, debate_id: debateId, status: 'ready', turn_id: trusted({ $regex: /^trn_/ }) })
        .sort({ created_at: 1 })
        .limit(100)
        .lean(),
    /** @param {string} id @param {object} changes @param {import('mongoose').ClientSession} [session] */
    update: (id, changes, session) =>
      Recording.findOneAndUpdate({ _id: id }, { $set: changes }, { ...after, session }).lean(),
    /** Never makes anything stay longer. @param {object} where @param {Date} at @param {import('mongoose').ClientSession} [session] */
    deleteBy: (where, at, session) =>
      Recording.updateMany(
        { ...where, status: present, $or: [{ delete_after: null }, { delete_after: trusted({ $gt: at }) }] },
        { $set: { delete_after: at } },
        { session },
      ),
    /** @param {Date} now @param {number} limit */
    due: (now, limit) =>
      Recording.find({
        status: trusted({ $in: ['pending', 'ready', 'deleting'] }),
        delete_after: trusted({ $lte: now }),
      })
        .limit(limit)
        .lean(),
    /** @param {any} userId @param {Date} before */
    countKeptBefore: (userId, before) =>
      Recording.countDocuments({ user_id: userId, status: 'ready', keep: true, created_at: trusted({ $lt: before }) }),
    /** @param {any} userId */
    kept: (userId) => Recording.find({ user_id: userId, status: 'ready', keep: true }).select('created_at').lean(),
    /** @param {object} where */
    all: (where) => Recording.find({ ...where, status: trusted({ $ne: 'deleted' }) }).lean(),
    /** @param {object} where */
    forget: (where) => Recording.deleteMany(where),
  };
}
