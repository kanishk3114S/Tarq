import mongoose from 'mongoose';

/**
 * Every collection is on one of these lists, and a test fails when a new one is on none of them. So nobody can add a
 * place for personal data that a deletion does not know (PRD 53.5).
 */
export const OWNED = [
  'achievements',
  'consents',
  'data_requests',
  'debate_evaluations',
  'debate_turns',
  'debates',
  'notifications',
  'quota_counters',
  'recordings',
  'refresh_sessions',
  'repairs',
  'skill_scores',
  'transcripts',
  'user_statistics',
];
/** Rows that hang on a debate. */
const OF_DEBATE = [
  'debate_evaluations',
  'debate_events',
  'debate_turns',
  'recordings',
  'repairs',
  'skill_scores',
  'transcripts',
];
/** Personal in another way, each with its own answer to a deletion. */
export const OTHER_PERSONAL = {
  users: 'the last thing to go',
  debate_events: 'found by the debate',
  idempotency_keys: 'found by the start of the key',
  usage_events: 'kept for the bill, and no longer points to anybody',
  outbox: 'ids only, gone after a week',
  feature_flags: 'which member of the team changed a switch last',
  audit_logs: 'what the team did, with a reference that leads nowhere once the account is gone',
};
export const NOT_PERSONAL = ['daily_challenges', 'evaluator_versions', 'migrations', 'skeleton_jobs', 'topics'];

/** A file is written a moment before or after its row, so only an old one counts. */
const SETTLED_MS = 24 * 3_600_000;

/**
 * Looks once a week for what a deletion left behind. It counts and never deletes: something here means a fault in the
 * code, and somebody has to read it first.
 * @param {{db: import('mongoose').Connection, storage: any, logger: import('pino').Logger}} dependencies
 */
export function createOrphans({ db, storage, logger }) {
  const without = async (collection, field, parent) => {
    const [found] = await db
      .collection(collection)
      .aggregate([
        { $match: { [field]: { $ne: null } } },
        { $group: { _id: `$${field}`, rows: { $sum: 1 } } },
        {
          $lookup: {
            from: parent,
            localField: '_id',
            foreignField: '_id',
            as: 'parent',
            pipeline: [{ $project: { _id: 1 } }],
          },
        },
        { $match: { parent: [] } },
        { $group: { _id: null, rows: { $sum: '$rows' } } },
      ])
      .toArray();
    return found?.rows ?? 0;
  };
  /** Files below a folder that no row knows. */
  const files = async (folder, isKnown) => {
    let count = 0;
    for await (const { key, at } of storage.list(`${folder}/`)) {
      if (at && Date.now() - at.getTime() < SETTLED_MS) continue;
      if (!(await isKnown(key))) count += 1;
    }
    return count;
  };
  const exists = async (collection, filter) =>
    (await db.collection(collection).findOne(filter, { projection: { _id: 1 } })) !== null;

  return {
    /** @param {string} requestId @returns {Promise<Record<string, number>>} Counts and nothing else. */
    async check(requestId) {
      const found = {};
      for (const name of OWNED) found[`${name}_without_user`] = await without(name, 'user_id', 'users');
      for (const name of OF_DEBATE) found[`${name}_without_debate`] = await without(name, 'debate_id', 'debates');
      found.recording_files = await files('recordings', (key) =>
        exists('recordings', { object_key: key, status: { $ne: 'deleted' } }),
      );
      found.avatar_files = await files('avatars', (key) =>
        exists('users', { _id: mongoose.Types.ObjectId.createFromHexString(key.split('/')[1]) }),
      );
      found.export_files = await files('exports', (key) =>
        exists('data_requests', { _id: key.split('/')[1], status: { $in: ['scheduled', 'running', 'ready'] } }),
      );
      const total = Object.values(found).reduce((sum, count) => sum + count, 0);
      const event = { event: 'orphans.checked', request_id: requestId, total, found };
      if (total) logger.error(event);
      else logger.info(event);
      return found;
    },
  };
}
