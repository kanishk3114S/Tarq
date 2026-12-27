import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { setRole } from '../src/commands/set-role.js';
import { createAuditRepository } from '../src/modules/audit/repository.js';
import { assertContract } from '../src/platform/contracts.js';
import { startAccounts } from './people.js';

let app;
beforeAll(async () => {
  app = await startAccounts(14, { limits: { otp_per_ip_hour: 10_000, otp_cooldown_seconds: 1 } });
});
afterAll(() => app.stop());

const words = 'A short and neutral text about the question.';
const topic = (slug, changes = {}) => ({
  slug,
  titles: { en: 'Museums should be free', hi: 'संग्रहालय मुफ़्त होने चाहिए', 'hi-Latn': 'Museum free hone chahiye' },
  background: { en: words },
  starters: { en: { for: 'Everybody should see them.', against: 'Somebody has to pay for them.' } },
  category: 'society',
  difficulty: 'beginner',
  sensitivity: 'standard',
  evidence_pack: [],
  needs_native_review: true,
  ...changes,
});
/** Somebody with a role, after the code from the email. */
async function editor(role = 'content_editor', { open = true } = {}) {
  const person = await app.person();
  await setRole(app.db, person.email, role);
  if (!open) return person;
  expect((await person.post('/admin/step-up')).status).toBe(202);
  const answer = await person.post('/admin/step-up', { code: await app.codeFor(person.email, /admin code/) });
  expect(answer.status).toBe(200);
  assertContract('admin-access', answer.data);
  return person;
}
const audit = (id) => app.db.collection('audit_logs').find({ target_id: id }).sort({ _id: 1 }).toArray();

describe('who may enter', () => {
  const ROUTES = [
    ['POST', '/admin/step-up', {}],
    ['GET', '/admin/access'],
    ['GET', '/admin/topics'],
    ['POST', '/admin/topics', topic('nobody')],
    ['GET', `/admin/topics/top_${'0'.repeat(32)}`],
    ['PUT', `/admin/topics/top_${'0'.repeat(32)}`, { ...topic('nobody'), version: 1 }],
    ['POST', `/admin/topics/top_${'0'.repeat(32)}/status`, { status: 'active', version: 1 }],
  ];
  test.each(ROUTES)('%s %s does not exist for an ordinary person', async (method, path, body) => {
    const person = await app.person();
    expect((await app.browser().send(method, path, body)).status).toBe(401);
    expect((await person.send(method, path, body)).status).toBe(404);
  });

  test.each(ROUTES.slice(1))('%s %s asks an editor for a code first (ADMIN-03)', async (method, path, body) => {
    const person = await editor('content_editor', { open: false });
    const answer = await person.send(method, path, body);
    expect([answer.status, answer.error.code]).toEqual([403, 'STEP_UP_REQUIRED']);
  });

  test('a wrong code opens nothing, and 12 hours later it is closed again', async () => {
    const person = await editor('admin', { open: false });
    await person.post('/admin/step-up');
    const code = await app.codeFor(person.email, /admin code/);
    const wrong = code === '000000' ? '000001' : '000000';
    expect((await person.post('/admin/step-up', { code: wrong })).error.code).toBe('OTP_INVALID');
    expect((await person.get('/admin/access')).status).toBe(403);
    expect((await person.post('/admin/step-up', { code })).status).toBe(200);
    expect((await person.get('/admin/access')).status).toBe(200);
    const sessions = app.db.collection('refresh_sessions');
    const { _id: id } = await sessions.findOne({ stepped_up_at: { $ne: null } }, { sort: { stepped_up_at: -1 } });
    await sessions.updateOne({ _id: id }, { $set: { stepped_up_at: new Date(Date.now() - 12 * 3_600_000 - 1) } });
    expect((await person.get('/admin/access')).status).toBe(403);
  });

  test('losing the role closes it at once', async () => {
    const person = await editor();
    await setRole(app.db, person.email, 'user');
    expect((await person.get('/admin/topics')).status).toBe(404);
  });

  test('nobody can give themselves a role', async () => {
    const person = await app.person();
    expect((await person.patch('/users/me', { role: 'admin' })).status).toBe(400);
    expect((await person.get('/users/me')).data.role).toBe('user');
  });

  test('the command says what happened and leaves an entry', async () => {
    const person = await app.person();
    expect(await setRole(app.db, person.email, 'admin')).toEqual({ from: 'user', to: 'admin' });
    expect(await setRole(app.db, 'nobody@example.com', 'admin')).toBeNull();
    await expect(setRole(app.db, person.email, 'root')).rejects.toThrow('one of these roles');
    const [entry] = await audit(person.id);
    expect(entry).toMatchObject({ before: { role: 'user' }, after: { role: 'admin' } });
    expect(JSON.stringify(entry)).not.toContain(person.email);
  });
});

describe('the topic editor', () => {
  test('write, publish, change, retire, and every step is written down (ADMIN-01, TOPIC-02)', async () => {
    const person = await editor();
    const visitor = app.browser();
    const made = await person.post('/admin/topics', topic('free-museums'));
    expect(made.status).toBe(201);
    assertContract('admin-topic', made.data);
    expect(made.data).toMatchObject({ status: 'draft', reviewed: false, source: 'editor', version: 1 });
    const { id } = made.data;
    const move = (status, version) => person.post(`/admin/topics/${id}/status`, { status, version });
    expect((await visitor.get(`/topics/${id}`)).status).toBe(404);

    const live = await move('active', 1);
    expect(live.data).toMatchObject({ status: 'active', reviewed: true, version: 2 });
    expect((await visitor.get(`/topics/${id}`)).status).toBe(200);
    expect(JSON.stringify((await visitor.get(`/topics/${id}`)).data)).not.toContain('reviewed');

    // New words were read by nobody yet.
    const changed = await person.send('PUT', `/admin/topics/${id}`, {
      ...topic('free-museums', { difficulty: 'advanced' }),
      version: 2,
    });
    expect(changed.data).toMatchObject({ status: 'draft', reviewed: false, difficulty: 'advanced', version: 3 });
    expect((await visitor.get(`/topics/${id}`)).status).toBe(404);

    expect((await move('retired', 3)).data.status).toBe('retired');
    expect((await move('active', 4)).error.code).toBe('DEBATE_STATE_CONFLICT');
    const entries = await audit(id);
    expect(entries.map(({ action }) => action)).toEqual([
      'topic.create',
      'topic.publish',
      'topic.save',
      'topic.retired',
    ]);
    expect(entries[2]).toMatchObject({ before: { difficulty: 'beginner' }, after: { difficulty: 'advanced' } });
    expect(entries.every((entry) => String(entry.actor_id) === person.id && entry.request_id)).toBe(true);
  });

  test('two editors at once: the second hears about it and nothing is lost', async () => {
    const [one, two] = [await editor(), await editor()];
    const { data } = await one.post('/admin/topics', topic('two-editors'));
    const save = (person, difficulty) =>
      person.send('PUT', `/admin/topics/${data.id}`, { ...topic('two-editors', { difficulty }), version: 1 });
    const answers = await Promise.all([save(one, 'advanced'), save(two, 'intermediate')]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(await audit(data.id)).toHaveLength(2);
  });

  test('refuses a taken address, too many words and a missing side, and writes nothing', async () => {
    const person = await editor();
    await person.post('/admin/topics', topic('taken'));
    const before = await app.db.collection('audit_logs').countDocuments();
    const issue = async (body) => (await person.post('/admin/topics', body)).error.details[0];
    expect(await issue(topic('taken'))).toEqual({ field: 'slug', issue: 'taken' });
    const long = Array(61).fill('word').join(' ');
    expect(await issue(topic('long', { background: { en: long } }))).toMatchObject({ field: 'background.en' });
    expect((await person.post('/admin/topics', topic('half', { starters: { en: { for: words } } }))).status).toBe(400);
    expect((await person.post('/admin/topics', { ...topic('extra'), status: 'active' })).status).toBe(400);
    expect((await person.post('/admin/topics', { ...topic('extra'), reviewed_by: person.id })).status).toBe(400);
    expect(await app.db.collection('audit_logs').countDocuments()).toBe(before);
  });

  test('lists every state, filtered and in pages', async () => {
    const person = await editor();
    const first = await person.get('/admin/topics?limit=50');
    assertContract('admin-topic-list', first.data);
    const rest = await person.get(`/admin/topics?limit=50&cursor=${first.json.meta.next_cursor}`);
    const slugs = [...first.data.topics, ...rest.data.topics].map(({ slug }) => slug);
    expect(slugs.length).toBeGreaterThanOrEqual(60);
    expect(new Set(slugs).size).toBe(slugs.length);
    const drafts = await person.get('/admin/topics?status=draft&q=museums');
    expect(drafts.data.topics.length).toBeGreaterThan(0);
    expect(drafts.data.topics.every(({ status }) => status === 'draft')).toBe(true);
    expect((await person.get('/admin/topics?status=secret')).status).toBe(400);
  });
});

test('the audit log cannot be changed or emptied through the app', async () => {
  const { model } = createAuditRepository(app.db.useDb(app.db.name));
  await expect(model.updateMany({}, { action: 'x' })).rejects.toThrow('only ever added to');
  await expect(model.deleteMany({})).rejects.toThrow('only ever added to');
});
