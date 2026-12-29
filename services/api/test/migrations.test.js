import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import { afterAll, beforeAll, describe, expect, inject, test } from 'vitest';
import { MIGRATIONS, migrate, warnAboutMigrations } from '../src/platform/migrations.js';

const connections = [];
const openDb = async () => {
  const uri = new URL(inject('stores').mongodbUri);
  uri.pathname = `/mig_${randomBytes(6).toString('hex')}`;
  const conn = await mongoose.createConnection(uri.href).asPromise();
  connections.push(conn);
  return conn;
};

const fakeLogger = () => {
  const errors = [];
  return { errors, error: (entry) => errors.push(entry) };
};

afterAll(async () => {
  await Promise.all(connections.map((conn) => conn.close()));
});

describe('migrations (DATA-01)', () => {
  let emptyDb;
  beforeAll(async () => {
    emptyDb = await openDb();
  });

  test('an empty database is marked up to date by warnAboutMigrations without error', async () => {
    const logger = fakeLogger();
    await warnAboutMigrations(emptyDb, logger);
    expect(logger.errors).toEqual([]);
    const recorded = await emptyDb.collection('migrations').distinct('_id');
    expect(recorded.sort()).toEqual(MIGRATIONS.map(({ id }) => id).sort());
    expect(await migrate(emptyDb)).toEqual([]);
  });

  test('a Phase 7 database warns until migrated, upgrades cleanly, and stays readable by old code', async () => {
    const db = await openDb();
    const completedAt = new Date('2026-12-20T10:15:00.000Z');
    const endedAt = new Date('2026-12-21T18:30:00.000Z');

    await db.collection('users').insertOne({ _id: 'usr_p7' });
    await db.collection('notifications').createIndex({ user_id: 1, debate_id: 1 }, { name: 'once', unique: true });
    await db.collection('notifications').insertOne({ _id: 'ntf_1', user_id: 'usr_p7', debate_id: 'deb_1' });
    await db.collection('debate_evaluations').insertOne({ _id: 'evl_1', status: 'ready', completed_at: completedAt });
    await db.collection('debates').insertOne({ _id: 'deb_1', status: 'completed', ended_at: endedAt });
    await db.collection('usage_events').insertOne({ _id: 'usg_1', debate_id: null, key: 'turn:deb_old:1' });

    const logger = fakeLogger();
    await warnAboutMigrations(db, logger);
    expect(logger.errors).toHaveLength(1);
    expect(logger.errors[0].event).toBe('database.migration_needed');
    expect(logger.errors[0].pending).toEqual(MIGRATIONS.map(({ id }) => id));

    const ran = await migrate(db);
    expect(ran).toEqual(MIGRATIONS.map(({ id }) => id));

    // Verify new fields and dropped index.
    const note = await db.collection('notifications').findOne({ _id: 'ntf_1' });
    expect(note).toMatchObject({ debate_id: 'deb_1', entity_id: 'deb_1', in_app: true });
    const indexes = await db.collection('notifications').indexes();
    expect(indexes.some((idx) => idx.name === 'once')).toBe(false);

    const evaluation = await db.collection('debate_evaluations').findOne({ _id: 'evl_1' });
    expect(evaluation.opened_at).toEqual(completedAt);
    expect(evaluation.completed_at).toEqual(completedAt);

    const debate = await db.collection('debates').findOne({ _id: 'deb_1' });
    expect(debate.practice_day).toBe('2026-12-21');
    expect(debate.practiced_at).toEqual(endedAt);
    expect(debate.ended_at).toEqual(endedAt);

    const usage = await db.collection('usage_events').findOne({ _id: 'usg_1' });
    expect(usage.key).toBe('usg_1');
    expect(usage.debate_id).toBeNull();

    // Running twice is a safe no-op.
    expect(await migrate(db)).toEqual([]);
  });

  test('two processes migrating at once succeed cleanly with one record per migration', async () => {
    const db = await openDb();
    await db.collection('notifications').insertOne({ _id: 'ntf_c', user_id: 'usr_c', debate_id: 'deb_c' });
    await Promise.all([migrate(db), migrate(db)]);
    const docs = await db.collection('migrations').find().toArray();
    expect(docs).toHaveLength(MIGRATIONS.length);
    const note = await db.collection('notifications').findOne({ _id: 'ntf_c' });
    expect(note.entity_id).toBe('deb_c');
  });
});
