import mongoose, { Schema } from 'mongoose';

const KEEP_SECONDS = 400 * 24 * 60 * 60;
const { trusted } = mongoose;
const OPEN = ['scheduled', 'running'];
const DELETION = 'deletion';
const EXPORT = 'export';

/**
 * Requests about somebody's own data. A finished deletion keeps no id and no address, only a reference that nobody
 * can turn back into a person, so a restored backup can have it applied again (PRD 53.5).
 */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, default: null },
    user_ref: { type: String, required: true },
    type: { type: String, enum: [DELETION, EXPORT], required: true },
    status: { type: String, enum: [...OPEN, 'completed', 'cancelled', 'ready', 'failed', 'expired'], required: true },
    run_after: { type: Date, required: true },
    sealed_address: { type: String, default: null },
    finished_at: { type: Date, default: null },
    /** The state that is written down outside the database, for a restore. */
    noted: { type: String, default: null },
    /** Only an export has these. */
    expires_at: { type: Date, default: null },
    size_bytes: { type: Number, default: null, min: 0 },
    recordings: { type: Number, default: null, min: 0 },
    recordings_left_out: { type: Number, default: null, min: 0 },
  },
  {
    collection: 'data_requests',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ status: 1, run_after: 1 }, { name: 'due' });
schema.index(
  { user_id: 1, type: 1 },
  { unique: true, name: 'one_open', partialFilterExpression: { status: { $in: OPEN } } },
);
schema.index({ finished_at: 1 }, { expireAfterSeconds: KEEP_SECONDS, name: 'retention' });

/** @param {import('mongoose').Connection} connection */
export function createDataRequestRepository(connection) {
  const Request = connection.model('DataRequest', schema);
  const after = { returnDocument: 'after' };
  return {
    model: Request,
    /** @param {object} request @param {import('mongoose').ClientSession} session */
    create: (request, session) => Request.create([{ ...request, status: 'scheduled' }], { session }),
    /** @param {any} userId */
    findOpen: (userId) => Request.findOne({ user_id: userId, type: DELETION, status: trusted({ $in: OPEN }) }).lean(),
    /** @param {Date} now @param {number} limit */
    findDue: (now, limit) =>
      Request.find({ type: DELETION, status: trusted({ $in: OPEN }), run_after: trusted({ $lte: now }) })
        .select('_id')
        .limit(limit)
        .lean(),
    /** When the deletion that waits longest was due. @returns {Promise<Date | undefined>} */
    oldestOpenDeletion: async () =>
      (
        await Request.findOne({ type: DELETION, status: trusted({ $in: OPEN }) })
          .sort({ run_after: 1 })
          .lean()
      )?.run_after,
    /** Deletions whose present state is not in the ledger yet. */
    unnoted: () =>
      Request.find({
        type: DELETION,
        $or: ['scheduled', 'completed', 'cancelled'].map((status) => ({ status, noted: trusted({ $ne: status }) })),
      })
        .limit(100)
        .lean(),
    /** @param {string} id @param {string} status */
    noted: (id, status) => Request.updateOne({ _id: id }, { noted: status }),
    /** Starts, or resumes one that a crash interrupted. @param {string} id @param {Date} now */
    start: (id, now) =>
      Request.findOneAndUpdate(
        { _id: id, type: DELETION, status: trusted({ $in: OPEN }), run_after: trusted({ $lte: now }) },
        { status: 'running' },
        after,
      ).lean(),
    /** Only before the work has begun. @param {any} userId @param {import('mongoose').ClientSession} session */
    cancel: (userId, session) =>
      Request.findOneAndUpdate(
        { user_id: userId, type: DELETION, status: 'scheduled' },
        { status: 'cancelled', sealed_address: null, finished_at: new Date() },
        { ...after, session },
      ).lean(),
    /** @param {string} id @param {import('mongoose').ClientSession} session */
    complete: (id, session) =>
      Request.updateOne(
        { _id: id, status: 'running' },
        { status: 'completed', user_id: null, sealed_address: null, finished_at: new Date() },
        { session },
      ),
    /** Everything except the deletion that is running now. @param {any} userId */
    forget: (userId) => Request.deleteMany({ user_id: userId, $or: [{ status: 'cancelled' }, { type: EXPORT }] }),

    /** For support: what was asked for lately. @param {any} userId */
    newestOf: (userId) => Request.find({ user_id: userId }).sort({ created_at: -1 }).limit(10).lean(),
    /** @param {any} userId */
    newestExport: (userId) => Request.findOne({ user_id: userId, type: EXPORT }).sort({ created_at: -1 }).lean(),
    /** @param {any} userId @param {string} id */
    findExport: (userId, id) => Request.findOne({ _id: id, user_id: userId, type: EXPORT }).lean(),
    /** @param {any} userId @returns {Promise<string[]>} */
    exportIds: (userId) => Request.distinct('_id', { user_id: userId, type: EXPORT }),
    /** @param {string} id */
    startExport: (id) =>
      Request.findOneAndUpdate(
        { _id: id, type: EXPORT, status: trusted({ $in: OPEN }) },
        { status: 'running' },
        after,
      ).lean(),
    /** @param {string} id @param {object} facts @param {import('mongoose').ClientSession} session */
    exportReady: (id, facts, session) =>
      Request.findOneAndUpdate(
        { _id: id, type: EXPORT, status: 'running' },
        { ...facts, status: 'ready', finished_at: new Date() },
        { ...after, session },
      ).lean(),
    /** @param {string} id */
    failExport: (id) =>
      Request.updateOne(
        { _id: id, type: EXPORT, status: trusted({ $in: OPEN }) },
        { status: 'failed', finished_at: new Date() },
      ),
    /** @param {Date} now @param {number} limit */
    exportsOver: (now, limit) =>
      Request.find({ type: EXPORT, status: 'ready', expires_at: trusted({ $lte: now }) })
        .select('_id')
        .limit(limit)
        .lean(),
    /** @param {Date} before @param {number} limit */
    exportsStuck: (before, limit) =>
      Request.find({ type: EXPORT, status: trusted({ $in: OPEN }), created_at: trusted({ $lte: before }) })
        .select('_id')
        .limit(limit)
        .lean(),
    /** @param {string} id */
    expireExport: (id) => Request.updateOne({ _id: id, type: EXPORT, status: 'ready' }, { status: 'expired' }),
  };
}
