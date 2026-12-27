import mongoose, { Schema } from 'mongoose';

const KEEP_SECONDS = 400 * 24 * 60 * 60;
const { trusted } = mongoose;
const OPEN = ['scheduled', 'running'];

/**
 * Requests about somebody's own data. A finished deletion keeps no id and no address, only a reference that nobody
 * can turn back into a person, so a restored backup can have it applied again (PRD 53.5).
 */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, default: null },
    user_ref: { type: String, required: true },
    type: { type: String, enum: ['deletion'], required: true },
    status: { type: String, enum: [...OPEN, 'completed', 'cancelled'], required: true },
    run_after: { type: Date, required: true },
    sealed_address: { type: String, default: null },
    finished_at: { type: Date, default: null },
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
    findOpen: (userId) => Request.findOne({ user_id: userId, status: trusted({ $in: OPEN }) }).lean(),
    /** @param {Date} now @param {number} limit */
    findDue: (now, limit) =>
      Request.find({ status: trusted({ $in: OPEN }), run_after: trusted({ $lte: now }) })
        .select('_id')
        .limit(limit)
        .lean(),
    /** Starts, or resumes one that a crash interrupted. @param {string} id @param {Date} now */
    start: (id, now) =>
      Request.findOneAndUpdate(
        { _id: id, status: trusted({ $in: OPEN }), run_after: trusted({ $lte: now }) },
        { status: 'running' },
        after,
      ).lean(),
    /** Only before the work has begun. @param {any} userId @param {import('mongoose').ClientSession} session */
    cancel: (userId, session) =>
      Request.findOneAndUpdate(
        { user_id: userId, status: 'scheduled' },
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
    /** Cancelled requests still name the person. @param {any} userId */
    forget: (userId) => Request.deleteMany({ user_id: userId, status: 'cancelled' }),
  };
}
