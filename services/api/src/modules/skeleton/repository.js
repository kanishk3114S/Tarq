import mongoose from 'mongoose';
import { skeletonModel } from './model.js';

const KEEP_MS = 24 * 60 * 60 * 1000;
const { trusted } = mongoose;

/** @param {import('mongoose').Connection} connection */
export function createSkeletonRepository(connection) {
  const Job = skeletonModel(connection);
  const after = { returnDocument: 'after' };
  return {
    model: Job,
    /** @param {{id: string, pace: string}} job @param {import('mongoose').ClientSession} session */
    create: ({ id, pace }, session) =>
      Job.create([{ _id: id, pace, status: 'queued', expires_at: new Date(Date.now() + KEEP_MS) }], { session }),
    /** @param {string} id */
    find: (id) => Job.findById(id).lean(),
    /** Returns null when the job is already finished. @param {string} id */
    start: (id) =>
      Job.findOneAndUpdate(
        { _id: id, status: trusted({ $in: ['queued', 'running'] }) },
        { status: 'running', $inc: { attempts: 1 } },
        after,
      ).lean(),
    /** Append sentence `index` only if it is the next one, so a repeated job cannot store it twice. @param {string} id @param {{index: number, text: string}} sentence */
    addSentence: (id, sentence) =>
      Job.updateOne(
        { _id: id, status: 'running', sentences: trusted({ $size: sentence.index }) },
        { $push: { sentences: sentence } },
      ),
    /** @param {string} id @param {number} count */
    complete: (id, count) =>
      Job.updateOne({ _id: id, status: 'running', sentences: trusted({ $size: count }) }, { status: 'completed' }),
    /** @param {string} id @param {string} code */
    fail: (id, code) =>
      Job.updateOne(
        { _id: id, status: trusted({ $in: ['queued', 'running'] }) },
        { status: 'failed', error_code: code },
      ),
    /** @param {Date} before @param {number} limit */
    findOverdue: (before, limit) =>
      Job.find({ status: trusted({ $in: ['queued', 'running'] }), updated_at: trusted({ $lt: before }) })
        .select('_id')
        .limit(limit)
        .lean(),
  };
}
