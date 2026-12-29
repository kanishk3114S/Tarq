import mongoose from 'mongoose';
import { newResourceId } from '../../platform/ids.js';
import { topicModel } from './model.js';

const DUPLICATE_KEY = 11000;
const { trusted } = mongoose;
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** @param {import('mongoose').Connection} connection */
export function createTopicRepository(connection) {
  const Topic = topicModel(connection);
  const after = { returnDocument: 'after', runValidators: true };
  return {
    model: Topic,
    /** Add the starter topics that are missing. Never changes one that is there. @param {object[]} topics @param {'draft' | 'active'} status */
    async addMissing(topics, status) {
      const known = new Set(await Topic.distinct('slug', { source: 'starter' }));
      const missing = topics.filter(({ slug }) => !known.has(slug));
      const rows = missing.map((topic) => ({ ...topic, _id: newResourceId('top'), source: 'starter', status }));
      try {
        // The api and the worker start together, so both may try. One wins each slug.
        if (rows.length) await Topic.insertMany(rows, { ordered: false });
      } catch (error) {
        if (error?.code !== DUPLICATE_KEY) throw error;
      }
    },
    /** @param {string} id */
    findActive: (id) => Topic.findOne({ _id: id, status: 'active' }).lean(),
    /** What TARQ may pick for everybody by itself: published, and nothing that needs care (TOPIC-05). */
    activeIds: () => Topic.distinct('_id', { status: 'active', sensitivity: 'standard' }),
    /** @param {string} id */
    find: (id) => Topic.findById(id).lean(),
    /** @param {{status?: string, category?: string, difficulty?: string, q?: string, after?: string, limit: number}} filter */
    list: ({ status, category, difficulty, q, after: slug, limit }) =>
      Topic.find({
        ...(status ? { status } : {}),
        ...(category ? { category } : {}),
        ...(difficulty ? { difficulty } : {}),
        ...(q ? { 'titles.en': trusted({ $regex: escaped(q), $options: 'i' }) } : {}),
        ...(slug ? { slug: trusted({ $gt: slug }) } : {}),
      })
        .sort({ slug: 1 })
        .limit(limit)
        .lean(),
    countByCategory: () =>
      Topic.aggregate([
        { $match: { status: 'active' } },
        { $group: { _id: '$category', count: { $sum: 1 }, careful: { $max: { $eq: ['$sensitivity', 'careful'] } } } },
      ]),
    /** @param {{difficulty?: string, category?: string, sensitivity?: string, except?: string[]}} filter @param {number} size */
    sample: ({ except = [], ...filter }, size) =>
      Topic.aggregate([{ $match: { status: 'active', ...filter, _id: { $nin: except } } }, { $sample: { size } }]),
    /** @param {object} topic @param {import('mongoose').ClientSession} session */
    create: async (topic, session) => (await Topic.create([topic], { session }))[0].toObject(),
    /** Only if nobody changed it since it was read. @param {string} id @param {number} version @param {object} changes @param {import('mongoose').ClientSession} session */
    change: (id, version, changes, session) =>
      Topic.findOneAndUpdate(
        { _id: id, version },
        { $set: changes, $inc: { version: 1 } },
        { ...after, session },
      ).lean(),
  };
}
