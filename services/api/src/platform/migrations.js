import { Schema } from 'mongoose';

const DUPLICATE_KEY = 11000;
const MISSING = 27;

/** `ignore` an index that is gone already, so every step can run twice. */
const dropIndex = async (db, collection, name) => {
  try {
    await db.collection(collection).dropIndex(name);
  } catch (error) {
    if (error.code !== MISSING && error.codeName !== 'NamespaceNotFound') throw error;
  }
};

/** DATA-01: in this order, each safe to repeat. Add at the end and never change one that was run. */
export const MIGRATIONS = [
  {
    id: '2026-12-29-notifications-per-entity',
    async run(db) {
      const rows = db.collection('notifications');
      await rows.updateMany({ entity_id: { $exists: false }, debate_id: { $exists: true } }, [
        { $set: { entity_id: '$debate_id', in_app: true } },
      ]);
      await dropIndex(db, 'notifications', 'once');
    },
  },
  {
    id: '2026-12-29-reports-seen-before',
    async run(db) {
      // Nobody recorded who had opened a report, so nobody is told that an old one is new.
      await db
        .collection('debate_evaluations')
        .updateMany({ status: { $in: ['ready', 'not_scored'] }, opened_at: { $exists: false } }, [
          { $set: { opened_at: '$completed_at' } },
        ]);
    },
  },
  {
    id: '2026-12-29-days-of-practice',
    async run(db) {
      // The time zone of that day is not known any more, so the end of the debate in UTC has to do.
      await db
        .collection('debates')
        .updateMany({ status: 'completed', practice_day: { $exists: false }, ended_at: { $type: 'date' } }, [
          {
            $set: {
              practiced_at: '$ended_at',
              practice_day: { $dateToString: { date: '$ended_at', format: '%Y-%m-%d' } },
            },
          },
        ]);
    },
  },
  {
    id: '2026-12-29-costs-without-a-trace',
    async run(db) {
      // The key of a cost names the turn it paid for. Where the debate is gone, the name has to go as well.
      await db.collection('usage_events').updateMany({ debate_id: null }, [{ $set: { key: '$_id' } }]);
    },
  },
];

const schema = new Schema(
  { _id: { type: String, required: true }, ran_at: { type: Date, required: true } },
  { collection: 'migrations', versionKey: false, strict: 'throw' },
);
const modelOf = (db) => db.models.Migration ?? db.model('Migration', schema);

/** @param {import('mongoose').Connection} db @returns {Promise<string[]>} */
async function pending(db) {
  const done = new Set(await modelOf(db).distinct('_id'));
  return MIGRATIONS.map(({ id }) => id).filter((id) => !done.has(id));
}

/** @param {import('mongoose').Connection} db @returns {Promise<string[]>} What was run now. */
export async function migrate(db) {
  const wanted = await pending(db);
  for (const { id, run } of MIGRATIONS.filter((item) => wanted.includes(item.id))) {
    await run(db);
    await modelOf(db)
      .create({ _id: id, ran_at: new Date() })
      .catch((error) => {
        if (error?.code !== DUPLICATE_KEY) throw error;
      });
  }
  return wanted;
}

/**
 * Starting never migrates (DATA-01). A database without people has nothing old in it, so it counts as up to date.
 * Otherwise this only says loudly that somebody forgot a step.
 * @param {import('mongoose').Connection} db @param {import('pino').Logger} logger
 */
export async function warnAboutMigrations(db, logger) {
  const wanted = await pending(db);
  if (!wanted.length) return;
  if (await db.collection('users').findOne({}, { projection: { _id: 1 } })) {
    logger.error({ event: 'database.migration_needed', pending: wanted });
    return;
  }
  const ranAt = new Date();
  // The api and the worker start together, so both may write the same line.
  await modelOf(db).bulkWrite(
    wanted.map((id) => ({
      updateOne: { filter: { _id: id }, update: { $setOnInsert: { ran_at: ranAt } }, upsert: true },
    })),
    { ordered: false },
  );
}
