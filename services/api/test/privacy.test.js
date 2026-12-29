import { createHash, randomBytes } from 'node:crypto';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { NOT_PERSONAL, OTHER_PERSONAL, OWNED } from '../src/modules/account/orphans.js';
import { COLLECTIONS } from '../src/modules/exports/collect.js';
import { assertContract } from '../src/platform/contracts.js';
import { SPEECH, scored, startDebateAi } from './debate-ai.js';
import { DUO, SOLO, debating, key } from './debate-people.js';
import { until } from './helpers.js';
import { startAccounts } from './people.js';
import { unzip } from './unzip.js';

const REQUEST = `req_${'e'.repeat(32)}`;
const BETTER = 'A later start helps because pupils sleep longer. My own school tried it and marks went up.';
const [FIRST] = SPEECH.split(/(?<=\.) /);
const report = {
  ...scored('solo').report,
  weakest: [
    {
      unit_id: 'a1',
      quote: { segment_id: 'U1.1', text: FIRST, turn_id: 'U1', start_ms: null, end_ms: null },
      criterion: 'evidence',
      weakness_type: 'unsupported_claim',
      weakness: 'No example is given.',
      why_it_matters: 'Nobody has to believe it.',
      stronger_version: 'For example, [add one].',
      label: 'AI suggestion',
    },
  ],
};
let ai;
let app;
let steps;
let parts;
beforeAll(async () => {
  ai = await startDebateAi();
  app = await startAccounts(16, {
    limits: { otp_per_ip_hour: 10_000, otp_cooldown_seconds: 1 },
    lifecycle: { available_modes: ['solo', 'duo'] },
    daily: { solo: 50, duo: 50 },
    env: { AI_SERVICE_URL: ai.url },
  });
  steps = debating(app);
  parts = app.worker.container;
});
afterAll(async () => {
  await app.stop();
  await ai.close();
});
beforeEach(() => {
  ai.answers.evaluate = ({ mode }) => scored(mode, 3, { report });
});

const table = (name) => app.db.collection(name);
const is = (id, status) => until(async () => (await table('debates').findOne({ _id: id })).status === status);
const ask = (person, own = key()) => person.post('/users/me/export', {}, own);
const ready = (person, id) =>
  until(async () => {
    const { data } = await person.get(`/users/me/export/${id}`);
    return data.status !== 'preparing' && data;
  });
const open = async (person, id) => {
  const { data } = await person.get(`/users/me/export/${id}/download`);
  assertContract('user-export-download', data);
  const response = await fetch(data.url);
  expect(response.headers.get('content-disposition')).toContain('attachment');
  return unzip(Buffer.from(await response.arrayBuffer()));
};
const filesOf = (part) => Array.from(app.storage.objects.keys()).filter((name) => name.includes(part));

/** A spoken SOLO debate that is kept, its report and a second try, a DUO debate, a picture and settings. */
async function busyPerson(bio = 'find-me-everywhere') {
  const person = await app.person();
  const picture = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#336699' } })
    .png()
    .toBuffer();
  await person.send('PUT', '/users/me/avatar', undefined, { raw: picture, headers: { 'content-type': 'image/png' } });
  await person.patch('/users/me', { bio });
  await person.patch('/users/me/settings', { privacy: { improvement: true, keep_audio: true } });

  const { id: solo } = await steps.running(person, { ...SOLO, input_mode: 'voice', keep_audio: true });
  const sound = randomBytes(4000);
  const { data } = await person.post(
    `/debates/${solo}/turns`,
    {
      input_type: 'voice',
      mime_type: 'audio/webm',
      size_bytes: sound.length,
      duration_ms: 15_000,
      checksum: createHash('sha256').update(sound).digest('hex'),
    },
    key(),
  );
  await fetch(data.upload.url, { method: 'PUT', headers: data.upload.headers, body: sound });
  await person.post(`/debates/${solo}/turns/${data.turn.id}/submit`);
  await until(async () => (await table('debate_turns').findOne({ _id: data.turn.id })).state === 'completed');
  await person.post(`/debates/${solo}/evaluation`, { transcript_checked: true }, key());
  await is(solo, 'completed');
  const again = { argument_unit_id: 'a1', input_type: 'text', content: BETTER };
  expect((await person.post(`/debates/${solo}/repairs`, again, key())).status).toBe(201);
  await until(async () => (await table('repairs').findOne({ debate_id: solo })).state === 'done');

  const { id: duo } = await steps.running(person, DUO);
  await until(async () => (await person.get(`/debates/${duo}/room`)).data.live.phase === 'rounds');
  return { ...person, solo, duo, sound };
}
const mongoId = (person) => mongoose.Types.ObjectId.createFromHexString(person.id);

describe('a copy of everything (PRD 53.4)', () => {
  test('holds what the person said and got, their sound, and nothing that is not theirs', async () => {
    const [person, other] = [await busyPerson(), await app.person()];
    const own = key();
    const asked = await ask(person, own);
    expect(asked.status).toBe(202);
    assertContract('user-export', asked.data);
    expect((await ask(person, own)).data.id).toBe(asked.data.id);
    const { id } = asked.data;
    const done = await ready(person, id);
    assertContract('user-export', done);
    expect(done).toMatchObject({ status: 'ready', recordings: 1, recordings_left_out: 0 });
    expect(new Date(done.expires_at) - Date.now()).toBeGreaterThan(71.9 * 3_600_000);
    expect(new Date(done.expires_at) - Date.now()).toBeLessThanOrEqual(72 * 3_600_000);

    const files = await open(person, id);
    const data = JSON.parse(files.get('data.json').toString());
    const page = files.get('index.html').toString();
    expect(data.profile).toMatchObject({ email: person.email, bio: 'find-me-everywhere' });
    expect(data.profile.settings.privacy.improvement).toBe(true);
    expect(data.debates.map(({ id: debate }) => debate).toSorted()).toEqual([person.solo, person.duo].toSorted());
    expect(data.turns.some(({ content }) => content === SPEECH)).toBe(true);
    expect(data.transcripts[0]).toMatchObject({ debate_id: person.solo, original_text: SPEECH });
    expect(data.reports[0].result).toMatchObject({ overall: 50, level_name: 'Adequate' });
    expect(data.repairs[0]).toMatchObject({ text: BETTER, comment: 'You now give an example.' });
    for (const part of ['consents', 'sessions', 'skill_scores', 'statistics', 'achievements', 'notifications'])
      expect([part, data[part].length > 0]).toEqual([part, true]);
    const [{ file }] = data.recordings;
    expect(files.get(file).equals(person.sound)).toBe(true);
    expect(page).toContain(`src="${file}"`);
    expect(page).toContain('teenagers sleep late');
    expect(page).toContain('You now give an example.');

    // Nothing that opens the account, nothing about the machinery, nobody else.
    const all = files.get('data.json').toString() + page;
    const user = await table('users').findOne({ email: person.email });
    for (const secret of [
      user.password_hash,
      user.avatar_key,
      other.email,
      'password_hash',
      'token_hash',
      'object_key',
    ])
      expect(all).not.toContain(secret);

    // The message says that it is ready and nothing else.
    const letter = await app.mailTo(person.email, /data is ready/);
    expect(JSON.stringify(letter)).not.toMatch(/teenagers|Adequate|find-me|exports\/|X-Amz/);
    const inbox = (await person.get('/notifications')).data;
    assertContract('notification-list', inbox);
    expect(inbox.notifications.some(({ type }) => type === 'export_ready')).toBe(true);

    // Only this person, only after a recent sign-in, once a day.
    expect((await other.get(`/users/me/export/${id}`)).status).toBe(404);
    expect((await other.get(`/users/me/export/${id}/download`)).status).toBe(404);
    expect((await app.browser().get(`/users/me/export/${id}`)).status).toBe(401);
    const second = await ask(person);
    expect([second.status, second.error.code]).toEqual([429, 'QUOTA_EXCEEDED']);
    const latest = (await person.get('/users/me/export')).data;
    assertContract('user-export-latest', latest);
    expect(latest.latest.id).toBe(id);
    expect(new Date(latest.next_at) - Date.now()).toBeGreaterThan(23 * 3_600_000);

    // Three days later.
    await table('data_requests').updateOne({ _id: id }, { $set: { expires_at: new Date(0) } });
    expect((await person.get(`/users/me/export/${id}/download`)).status).toBe(404);
    await parts.exports.sweep();
    expect(filesOf(id)).toEqual([]);
    expect((await person.get(`/users/me/export/${id}`)).data.status).toBe('expired');
  });

  test('asking and opening need a recent sign-in, and asking needs a key', async () => {
    const person = await app.person();
    expect((await person.post('/users/me/export', {})).error.code).toBe('VALIDATION_ERROR');
    const { data } = await ask(person);
    await ready(person, data.id);
    await table('refresh_sessions').updateMany(
      { user_id: mongoId(person) },
      { $set: { authenticated_at: new Date(Date.now() - 11 * 60_000) } },
    );
    expect((await ask(person)).error.code).toBe('RECENT_AUTH_REQUIRED');
    expect((await person.get(`/users/me/export/${data.id}/download`)).error.code).toBe('RECENT_AUTH_REQUIRED');
    // Looking whether it is ready does not.
    expect((await person.get('/users/me/export')).status).toBe(200);
  });

  test('two requests at the same moment make one copy', async () => {
    const person = await app.person();
    const answers = await Promise.all([ask(person), ask(person), ask(person)]);
    expect(answers.map(({ status }) => status).toSorted()).toEqual([202, 429, 429]);
    expect(await table('data_requests').countDocuments({ user_id: mongoId(person), type: 'export' })).toBe(1);
  });

  test('one that failed or got stuck says so, leaves no file and does not use up the day', async () => {
    const person = await app.person();
    const user = mongoId(person);
    const stuck = { user_id: user, user_ref: 'r', type: 'export', status: 'running', run_after: new Date() };
    const id = `exp_${'1'.repeat(32)}`;
    app.storage.objects.set(`exports/${id}/tarq-data.zip`, { body: Buffer.from('x'), type: 'application/zip' });
    const day = new Date(Date.now() - 25 * 3_600_000);
    await table('data_requests').insertOne({ _id: id, ...stuck, created_at: day, updated_at: day });
    await parts.exports.sweep();
    expect((await person.get('/users/me/export')).data).toMatchObject({ latest: { status: 'failed' }, next_at: null });
    expect(filesOf(id)).toEqual([]);
    const { data } = await ask(person);
    await parts.exports.fail(data.id);
    const answer = await ask(person);
    expect(answer.status).toBe(202);
  });

  test('sound that does not fit is left out, and both files say so', async () => {
    const person = await app.person();
    const user = mongoId(person);
    const rows = [1, 2].map((number) => ({
      _id: `rec_${String(number).repeat(32)}`,
      debate_id: `dbt_${'0'.repeat(32)}`,
      turn_id: `trn_${String(number).repeat(32)}`,
      user_id: user,
      kind: 'user_original',
      object_key: `recordings/big${number}/original`,
      mime_type: 'audio/webm',
      // The row says how large it is. The limit is 500 MB.
      size: number === 1 ? 600 * 1024 * 1024 : 3,
      status: 'ready',
      keep: true,
      created_at: new Date(),
    }));
    await table('recordings').insertMany(rows);
    app.storage.objects.set('recordings/big2/original', { body: Buffer.from('abc'), type: 'audio/webm' });
    const { data } = await ask(person);
    expect(await ready(person, data.id)).toMatchObject({ recordings: 1, recordings_left_out: 1 });
    const files = await open(person, data.id);
    expect(files.get('index.html').toString()).toContain('1 recording did not fit');
    const left = JSON.parse(files.get('data.json').toString()).recordings.find(({ file }) => file === null);
    expect(left.id).toBe(rows[0]._id);
    await table('recordings').deleteMany({ user_id: user });
    app.storage.objects.delete('recordings/big2/original');
  });
});

describe('deletion (PRD 53.5)', () => {
  test('every collection has an owner in the deletion, the export and the weekly check', async () => {
    const names = (await app.db.db.listCollections().toArray())
      .map(({ name }) => name)
      .filter((name) => !name.startsWith('system.'));
    const known = [...OWNED, ...Object.keys(OTHER_PERSONAL), ...NOT_PERSONAL];
    expect(names.filter((name) => !known.includes(name))).toEqual([]);
    expect(OWNED.filter((name) => !COLLECTIONS.includes(name))).toEqual([]);
    for (const name of names) {
      const row = await table(name).findOne({ user_id: { $exists: true } });
      if (row) expect([name, OWNED.includes(name)]).toEqual([name, true]);
    }
  });

  test('a person with everything leaves nothing: rows, sound, pictures, copies and memory', async () => {
    const [person, other] = [await busyPerson('only-this-person'), await busyPerson()];
    const { data: copy } = await ask(person);
    await ready(person, copy.id);
    const user = mongoId(person);
    const keys = (await table('recordings').find({ user_id: user }).toArray()).map(({ object_key: name }) => name);
    expect(keys.length).toBeGreaterThan(0);
    const idsOf = async (name) =>
      (await table(name).find({ user_id: user }).toArray()).map(({ _id: id }) => String(id));
    const [turns, reports] = await Promise.all(['debate_turns', 'debate_evaluations'].map(idsOf));
    const countOf = (id) =>
      Promise.all(OWNED.map(async (name) => [name, await table(name).countDocuments({ user_id: id })]));
    const before = Object.fromEntries(await countOf(user));
    expect(Object.entries(before).filter(([, count]) => count === 0)).toEqual([]);
    const others = await countOf(mongoId(other));

    await person.post('/users/me/deletion');
    await person.post('/users/me/deletion', { code: await app.codeFor(person.email, /deletion code/) });
    // Seven days later.
    await table('data_requests').updateOne({ user_id: user, type: 'deletion' }, { $set: { run_after: new Date(0) } });
    await parts.account.queueDueDeletions(REQUEST);
    await app.mailTo(person.email, /is deleted/);

    const wanted = [
      person.id,
      person.email,
      'only-this-person',
      person.solo,
      person.duo,
      copy.id,
      ...turns,
      ...reports,
    ];
    const found = [];
    for (const { name } of await app.db.db.listCollections().toArray()) {
      // Jobs that were sent: ids of things that are gone, for a week.
      if (name === 'outbox') continue;
      for (const row of await table(name).find().toArray())
        for (const text of wanted) if (JSON.stringify(row).includes(text)) found.push([name, text]);
    }
    expect(found).toEqual([]);
    expect(JSON.stringify(await table('outbox').find().toArray())).not.toMatch(
      new RegExp(`${person.id}|${person.email}|only-this-person`),
    );
    expect([...filesOf(person.id), ...filesOf(copy.id)]).toEqual([]);
    expect(keys.filter((name) => app.storage.objects.has(name))).toEqual([]);
    expect(ai.to(`/threads/${person.duo}`).length).toBeGreaterThan(0);
    // Nobody else lost anything.
    expect(await countOf(mongoId(other))).toEqual(others);
  });

  test('a backup that comes back does not bring back what was deleted since (PRD 53.5)', async () => {
    const [gone, back, one] = [await busyPerson(), await app.person(), await busyPerson()];
    const own = ['users', 'debates', 'debate_turns', 'recordings', 'data_requests'];
    const start = async (person) =>
      parts.account.startDeletion(await table('users').findOne({ _id: mongoId(person) }), { requestId: REQUEST });
    await start(back);
    const saved = {};
    for (const name of own) saved[name] = await table(name).find().toArray();

    await start(gone);
    await table('data_requests').updateOne({ user_id: mongoId(gone) }, { $set: { run_after: new Date(0) } });
    await parts.account.queueDueDeletions(REQUEST);
    await until(async () => !(await table('users').findOne({ _id: mongoId(gone) })));
    await parts.auth.sessions.start(await table('users').findOne({ _id: mongoId(back) }), { requestId: REQUEST });
    await one.del(`/debates/${one.duo}`);
    await table('debates').updateOne({ _id: one.duo }, { $set: { deleted_at: new Date(0) } });
    await parts.sweepDebates(REQUEST);
    await until(async () => {
      await parts.ledger.note();
      return (await table('data_requests').countDocuments({ status: 'completed', noted: { $ne: 'completed' } })) === 0;
    });
    const written = [...app.storage.objects].filter(([name]) => name.startsWith('ledger/'));
    const text = written.map(([name, { body }]) => name + body).join('');
    expect(text).toContain(one.duo);
    for (const { id, email } of [gone, back, one]) {
      expect(text).not.toContain(id);
      expect(text).not.toContain(email);
    }

    for (const name of own) {
      await table(name).deleteMany({});
      if (saved[name].length) await table(name).insertMany(saved[name]);
    }
    expect(await table('users').findOne({ _id: mongoId(gone) })).not.toBeNull();
    const done = await parts.reapplyDeletions();
    expect(done).toMatchObject({ accounts_deleted: 1, deletions_cancelled: 1, debates: 1 });
    expect(await table('users').findOne({ _id: mongoId(gone) })).toBeNull();
    expect(await table('debates').countDocuments({ user_id: mongoId(gone) })).toBe(0);
    expect((await table('users').findOne({ _id: mongoId(back) })).status).toBe('active');
    expect(await table('debates').findOne({ _id: one.duo })).toBeNull();
    expect(await table('debates').findOne({ _id: one.solo })).not.toBeNull();
    const again = await parts.reapplyDeletions();
    expect(Object.values(again).filter((count) => count > 0)).toEqual([]);
  });

  test('an empty bucket is not taken for recordings that were deleted', async () => {
    const person = await busyPerson();
    const sounds = [...app.storage.objects].filter(([name]) => name.startsWith('recordings/'));
    for (const [name] of sounds) app.storage.objects.delete(name);
    await expect(parts.reapplyDeletions()).rejects.toThrow(/bucket has none/);
    for (const [name, object] of sounds) app.storage.objects.set(name, object);
    const kept = { user_id: mongoId(person), status: 'ready' };
    expect(await table('recordings').countDocuments(kept)).toBeGreaterThan(0);
  });

  test('a copy that is being made while the account goes is thrown away', async () => {
    const person = await app.person();
    const { data } = await ask(person);
    await ready(person, data.id);
    await table('data_requests').updateOne({ _id: data.id }, { $set: { status: 'running' } });
    await table('users').updateOne({ _id: mongoId(person) }, { $set: { status: 'deleting' } });
    await parts.exports.run({ resource_id: data.id, request_id: REQUEST }, new AbortController().signal);
    expect(filesOf(data.id)).toEqual([]);
    expect((await table('data_requests').findOne({ _id: data.id })).status).toBe('failed');
  });

  test('the weekly check counts what was left behind and names nobody', async () => {
    const clean = await parts.orphans.check(REQUEST);
    expect(Object.entries(clean).filter(([, count]) => count > 0)).toEqual([]);
    const ghost = new mongoose.Types.ObjectId();
    const old = new Date(Date.now() - 48 * 3_600_000);
    await table('achievements').insertOne({ user_id: ghost, achievement_code: 'first_debate' });
    await table('debate_events').insertOne({ debate_id: 'dbt_ghost' });
    const left = ['recordings/ghost/original', `avatars/${ghost}/a-64.webp`, 'exports/exp_ghost/tarq-data.zip'];
    for (const name of left) app.storage.objects.set(name, { body: Buffer.from('x'), type: 'x', at: old });
    app.storage.objects.set('recordings/new/original', { body: Buffer.from('x'), type: 'x', at: new Date() });
    const found = await parts.orphans.check(REQUEST);
    expect(Object.fromEntries(Object.entries(found).filter(([, count]) => count > 0))).toEqual({
      achievements_without_user: 1,
      debate_events_without_debate: 1,
      recording_files: 1,
      avatar_files: 1,
      export_files: 1,
    });
    // It only counts.
    expect(left.every((name) => app.storage.objects.has(name))).toBe(true);
    await table('achievements').deleteOne({ user_id: ghost });
    await table('debate_events').deleteOne({ debate_id: 'dbt_ghost' });
    for (const name of [...left, 'recordings/new/original']) app.storage.objects.delete(name);
  });
});
