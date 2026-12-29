import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { MIGRATIONS, migrate } from '../src/platform/migrations.js';
import { addDays, localDay } from '../src/platform/local-time.js';
import { createReminders } from '../src/modules/notifications/reminders.js';
import { assertContract } from '../src/platform/contracts.js';
import { SPEECH, scored, startDebateAi } from './debate-ai.js';
import { SOLO, debating, key } from './debate-people.js';
import { until } from './helpers.js';
import { startAccounts } from './people.js';

const REQUEST = `req_${'c'.repeat(32)}`;
let ai;
let app;
let steps;
let parts;
beforeAll(async () => {
  ai = await startDebateAi();
  app = await startAccounts(4, {
    limits: { otp_per_ip_hour: 10_000 },
    lifecycle: { available_modes: ['solo'] },
    daily: { solo: 50 },
    env: { AI_SERVICE_URL: ai.url },
  });
  steps = debating(app);
  parts = app.worker.container;
});
afterAll(async () => {
  await app.stop();
  await ai.close();
});
const table = (name) => app.db.collection(name);
const row = async (person) => table('users').findOne({ email: person.email });
/** Somebody in Greenwich, so the clock of the test is theirs. */
const inUtc = async () => {
  const person = await app.person();
  await table('users').updateOne({ email: person.email }, { $set: { timezone: 'UTC' } });
  return person;
};
const get = async (person, path, contract) => {
  const { status, data } = await person.get(path);
  expect(status).toBe(200);
  assertContract(contract, data);
  return data;
};
/** One written speech and its report, which nobody opens. */
async function debate(person, { level = 3, extra = {}, setup = SOLO, topic } = {}) {
  ai.answers.evaluate = ({ mode }) => scored(mode, level, extra);
  const body = { topic: { topic_id: topic ?? (await steps.topic()) }, ...setup };
  const { data: draft } = await person.post('/debates', body, key());
  await steps.act(person, 'start', draft);
  await person.post(`/debates/${draft.id}/turns`, { input_type: 'text', content: SPEECH }, key());
  const asked = await person.post(`/debates/${draft.id}/evaluation`, { transcript_checked: true }, key());
  expect(asked.status).toBe(202);
  await until(async () => (await table('debates').findOne({ _id: draft.id })).status === 'completed');
  return draft.id;
}

describe('statistics (DATA-03, ANA-01 to ANA-03)', () => {
  test('wiped and worked out again, they are exactly what they were', async () => {
    const person = await app.person();
    const { _id: userId } = await row(person);
    await debate(person, { level: 2 });
    await debate(person, { level: 4, extra: { labels: ['low_confidence'], counts_in_trends: false } });
    await debate(person, { level: 5 });
    const read = async () => ({
      statistics: await table('user_statistics').findOne(
        { user_id: userId },
        { projection: { _id: 0, updated_at: 0, created_at: 0 } },
      ),
      skills: await table('skill_scores')
        .find({ user_id: userId }, { projection: { _id: 0, created_at: 0, updated_at: 0 } })
        .sort({ evaluation_id: 1, skill: 1 })
        .toArray(),
      debates: await table('debates')
        .find({ user_id: userId }, { projection: { score_summary: 1, counts_in_trends: 1, evaluator_version: 1 } })
        .sort({ _id: 1 })
        .toArray(),
    });
    const before = await read();
    expect(before.statistics).toMatchObject({ scored_debates: 3, modes: { solo: { scored: 3 } } });
    expect(before.skills.length).toBeGreaterThan(10);
    expect(await parts.statistics.problems(userId)).toEqual([]);

    await table('user_statistics').deleteMany({ user_id: userId });
    await table('skill_scores').deleteMany({ user_id: userId });
    await table('debates').updateMany(
      { user_id: userId },
      { $set: { 'score_summary.total': 1, counts_in_trends: false, evaluator_version: 'lost' } },
    );
    expect(await parts.statistics.problems(userId)).toEqual(['skill_scores', 'debates', 'user_statistics']);
    await parts.statistics.rebuild(userId);
    expect(await read()).toEqual(before);
    expect(await parts.statistics.problems(userId)).toEqual([]);
  });

  test('every night a mismatch is counted, and nothing is repaired behind anybody', async () => {
    const person = await app.person();
    const { _id: userId } = await row(person);
    await debate(person);
    expect(await parts.statistics.check(REQUEST)).toBe(0);
    await table('user_statistics').updateOne({ user_id: userId }, { $set: { scored_debates: 9 } });
    expect(await parts.statistics.check(REQUEST)).toBe(1);
    expect((await table('user_statistics').findOne({ user_id: userId })).scored_debates).toBe(9);
    await parts.statistics.rebuild(userId);
    expect(await parts.statistics.check(REQUEST)).toBe(0);
  });

  test('a deleted debate leaves every number, and comes back with "undo"', async () => {
    const person = await app.person();
    const id = await debate(person);
    const count = async () => (await get(person, '/analytics/practice', 'analytics-practice')).total;
    const stored = async () =>
      (await table('user_statistics').findOne({ user_id: (await row(person))._id })).scored_debates;
    expect([await count(), await stored()]).toEqual([1, 1]);
    expect((await person.del(`/debates/${id}`)).status).toBeLessThan(300);
    expect([await count(), await stored()]).toEqual([0, 0]);
    expect((await person.post(`/debates/${id}/restore`)).status).toBe(200);
    expect([await count(), await stored()]).toEqual([1, 1]);
  });

  test('speech is only your own, of finished debates, and out of every score (SPEECH-01, SPEECH-02)', async () => {
    const person = await app.person();
    const id = await debate(person);
    expect(await get(person, '/analytics/speech', 'analytics-speech')).toMatchObject({ debates: [], ranges: [] });
    const { _id: userId } = await row(person);
    const turn = await table('debate_turns').findOne({ debate_id: id, participant: 'user' });
    const text = `Um, ${SPEECH}`;
    const transcript = (changes) => ({
      ...{ _id: `trs_${randomUUID().replaceAll('-', '')}`, debate_id: id, turn_id: turn._id, user_id: userId },
      ...{ original_segments: [{ id: 's1', start_ms: 0, end_ms: 30_000, text }], words: null, duration_ms: 30_000 },
      ...{ is_verbatim: true, created_at: new Date(), ...changes },
    });
    await table('transcripts').insertOne(transcript({}));
    // Words that were thrown away and said again do not count twice.
    await table('transcripts').insertOne(transcript({ turn_id: `trn_${'0'.repeat(32)}` }));
    const scores = await table('debate_evaluations').find({ user_id: userId }).toArray();
    const { debates, ranges } = await get(person, '/analytics/speech', 'analytics-speech');
    expect(debates).toHaveLength(1);
    expect(debates[0]).toMatchObject({ debate_id: id, pauses: null, fillers: { count: 1, places: [{ at_ms: 0 }] } });
    expect(debates[0].words).toBe(text.split(' ').length);
    expect(ranges).toEqual([{ language: 'en', debates: 1, range: null }]);
    expect(await table('debate_evaluations').find({ user_id: userId }).toArray()).toEqual(scores);

    const other = await app.person();
    expect((await get(other, '/analytics/speech', 'analytics-speech')).debates).toEqual([]);
    await person.del(`/debates/${id}`);
    expect((await get(person, '/analytics/speech', 'analytics-speech')).debates).toEqual([]);
    expect((await app.browser().get('/analytics/speech')).status).toBe(401);
  });

  test('the progress page: average of three, a second try, and what comes back in three reports', async () => {
    const person = await app.person();
    const weak = (unit) => ({
      unit_id: unit,
      quote: { segment_id: 'U1.1', text: 'teenagers sleep late', turn_id: 'U1', start_ms: null, end_ms: null },
      ...{ criterion: 'evidence', weakness_type: 'unsupported_claim', weakness: 'No source.' },
      ...{ why_it_matters: 'It could be guessed.', stronger_version: 'Say how you know.', label: 'AI suggestion' },
    });
    const { report } = scored('solo');
    const extra = { report: { ...report, weakest: [weak('A1')] } };
    const first = await debate(person, { level: 2, extra });
    const { data: again } = await person.post(`/debates/${first}/repeat`, { switch_side: false }, key());
    await steps.act(person, 'start', again);
    await person.post(`/debates/${again.id}/turns`, { input_type: 'text', content: SPEECH }, key());
    ai.answers.evaluate = ({ mode }) => scored(mode, 4, extra);
    await person.post(`/debates/${again.id}/evaluation`, { transcript_checked: true }, key());
    await until(async () => (await table('debates').findOne({ _id: again.id })).status === 'completed');
    await debate(person, { level: 3, extra });

    const data = await get(person, '/analytics/progress', 'analytics-progress');
    expect(data.modes.solo.map(({ overall, average }) => [overall, average])).toEqual([
      [30, null],
      [70, null],
      [50, 50],
    ]);
    expect(data.before_after).toMatchObject([
      { attempts: 2, change: 'up', first: { debate_id: first }, latest: { debate_id: again.id } },
    ]);
    expect(data.recurring).toMatchObject([{ weakness_type: 'unsupported_claim', reports: [{}, {}, {}] }]);
    expect(await get(person, '/analytics/practice', 'analytics-practice')).toMatchObject({
      total: 3,
      modes: [{ key: 'solo', count: 3 }],
      languages: [{ key: 'en', count: 3 }],
      sides: [{ key: 'for', count: 3 }],
    });
    const other = await app.person();
    expect((await get(other, '/analytics/progress', 'analytics-progress')).recurring).toEqual([]);
  });
});

describe('notifications (PRD 25)', () => {
  test('a report is told once, counted, and settled by opening it', async () => {
    const person = await app.person();
    const id = await debate(person);
    const inbox = await get(person, '/notifications', 'notification-list');
    expect(inbox).toMatchObject({ unread: 1, notifications: [{ type: 'report_ready', debate_id: id, read: false }] });
    const user = await row(person);
    expect(await parts.notifications.add(user, { type: 'report_ready', entity_id: id, debate_id: id })).toBe(false);
    expect((await get(person, '/dashboard', 'dashboard')).next_action.data).toMatchObject({
      kind: 'read_report',
      debate_id: id,
    });
    await person.get(`/debates/${id}/evaluation`);
    expect((await get(person, '/notifications', 'notification-list')).unread).toBe(0);
    expect((await get(person, '/dashboard', 'dashboard')).next_action.data.kind).not.toBe('read_report');
  });

  test('whoever waits on the page is not told', async () => {
    const person = await app.person();
    const { _id: userId } = await row(person);
    const { data: draft } = await person.post('/debates', { topic: { topic_id: await steps.topic() }, ...SOLO }, key());
    await steps.act(person, 'start', draft);
    const line = await fetch(`${app.base}/debates/${draft.id}/events`, {
      headers: {
        authorization: `Bearer ${person.state.token}`,
        origin: 'http://localhost:5173',
        'x-tarq-client': 'web',
      },
    });
    expect(await parts.notifications.isHere(userId, draft.id)).toBe(true);
    await line.body.cancel();
    await until(async () => !(await parts.notifications.isHere(userId, draft.id)));
    await parts.notifications.here(userId, draft.id);
    await person.post(`/debates/${draft.id}/turns`, { input_type: 'text', content: SPEECH }, key());
    await person.post(`/debates/${draft.id}/evaluation`, { transcript_checked: true }, key());
    await until(async () => (await table('debates').findOne({ _id: draft.id })).status === 'completed');
    expect(await get(person, '/notifications', 'notification-list')).toEqual({ unread: 0, notifications: [] });
  });

  test('all of them at once, and never those of somebody else', async () => {
    const [person, other] = [await app.person(), await app.person()];
    await debate(person);
    const { notifications } = await get(person, '/notifications', 'notification-list');
    const stolen = await other.post('/notifications/read', { ids: [notifications[0].id] });
    expect(stolen.data).toEqual({ unread: 0, notifications: [] });
    expect((await get(person, '/notifications', 'notification-list')).unread).toBe(1);
    expect((await person.post('/notifications/read', { all: true })).data.unread).toBe(0);
    expect((await person.post('/notifications/read', {})).status).toBe(400);
    expect((await app.browser().get('/notifications')).status).toBe(401);
  });

  test('an email waits for the morning, holds no words of the debate, and one click ends them (NOTIF-01, NOTIF-02)', async () => {
    const person = await app.person();
    const settings = { notifications: { report_ready: true } };
    assertContract('user-settings', (await person.patch('/users/me/settings', settings)).data);
    const id = await debate(person);
    const stored = await table('notifications').findOne({ debate_id: id });
    const user = await row(person);
    const hour = Number(
      new Date(stored.email_at).toLocaleString('en-GB', { hour: '2-digit', timeZone: user.timezone }),
    );
    expect(hour).toBeGreaterThanOrEqual(9);
    expect(hour).toBeLessThan(21);

    // Whatever time it is here, look at it at noon.
    const zones = ['UTC', 'Asia/Kolkata', 'America/New_York', 'Pacific/Auckland', 'America/Los_Angeles', 'Asia/Tokyo'];
    const awake = zones.find((zone) => {
      const now = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', timeZone: zone }));
      return now >= 10 && now < 20;
    });
    await table('users').updateOne({ _id: user._id }, { $set: { timezone: awake } });
    await table('notifications').updateOne({ _id: stored._id }, { $set: { email_at: new Date(0) } });
    await parts.notifications.sweepEmails(REQUEST);
    const mail = await app.mailTo(person.email, /report is ready/);
    const words = `${mail.subject} ${mail.text}`;
    expect(words).toContain(`/app/debate/${id}/report`);
    expect(words).not.toMatch(/teenagers|Adequate|\b50\b|score/i);
    expect(mail.headers['list-unsubscribe-post']).toBe('List-Unsubscribe=One-Click');
    expect(mail.headers['list-unsubscribe']).toContain('/api/v1/notifications/unsubscribe?token=');
    const token = /\/unsubscribe#(\S+)/.exec(mail.text)[1];

    // A mail program: no session, no origin, a form.
    const post = (path, options) => fetch(`${app.base}${path}`, { method: 'POST', ...options });
    const form = { 'content-type': 'application/x-www-form-urlencoded' };
    const broken = await post('/notifications/unsubscribe?token=nonsense', {
      headers: form,
      body: 'List-Unsubscribe=One-Click',
    });
    expect(broken.status).toBe(400);
    const done = await post(`/notifications/unsubscribe?token=${encodeURIComponent(token)}`, {
      headers: form,
      body: 'List-Unsubscribe=One-Click',
    });
    expect(done.status).toBe(200);
    assertContract('unsubscribe-result', (await done.json()).data);
    expect((await get(person, '/users/me/settings', 'user-settings')).notifications.report_ready).toBe(false);
    await debate(person);
    expect(await table('notifications').countDocuments({ user_id: user._id, email_at: { $ne: null } })).toBe(0);
  });

  test('security is always told, and cannot be switched off', async () => {
    const person = await app.person();
    const off = { report_ready_app: false, streak_reminder_app: false, weekly_progress_app: false };
    await person.patch('/users/me/settings', { notifications: off });
    const phone = app.browser('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36');
    await phone.post('/auth/login', { email: person.email, password: 'a long enough phrase' });
    const inbox = await until(async () => {
      const data = await get(person, '/notifications', 'notification-list');
      return data.unread > 0 && data;
    });
    expect(inbox.notifications[0]).toMatchObject({ type: 'new_sign_in', debate_id: null });
    expect((await person.patch('/users/me/settings', { notifications: { new_sign_in: false } })).status).toBe(400);
  });

  test('a streak reminder at six, once a day, only to those who asked and only while there is something to keep', async () => {
    const person = await inUtc();
    const user = await row(person);
    const remindAt = (iso, days) =>
      createReminders({
        users: {
          withSwitch: async function* () {
            yield await row(person);
          },
          find: async () => row(person),
        },
        debates: { activeSince: async () => [], history: async () => [] },
        notifications: parts.notifications,
        practice: { todayOf: () => iso.slice(0, 10), streakFor: async () => days },
        rules: app.context.product.limits.notifications,
        now: () => Date.parse(iso),
      })();
    const count = () => table('notifications').countDocuments({ user_id: user._id, type: 'streak_reminder' });
    const alive = { current: 4, done_today: false };
    await remindAt('2026-12-29T18:10:00Z', alive);
    expect(await count()).toBe(0);
    await person.patch('/users/me/settings', { notifications: { streak_reminder_app: true } });
    await remindAt('2026-12-29T17:50:00Z', alive);
    await remindAt('2026-12-29T21:10:00Z', alive);
    await remindAt('2026-12-29T18:10:00Z', { current: 4, done_today: true });
    await remindAt('2026-12-29T18:10:00Z', { current: 0, done_today: false });
    expect(await count()).toBe(0);
    await remindAt('2026-12-29T18:10:00Z', alive);
    await remindAt('2026-12-29T18:25:00Z', alive);
    expect(await count()).toBe(1);
    await remindAt('2026-12-30T18:10:00Z', alive);
    expect(await count()).toBe(2);
  });

  test('the week is counted on Monday morning, for those who debated in it', async () => {
    const person = await inUtc();
    const id = await debate(person);
    const user = await row(person);
    const history = async () =>
      ['2026-12-21', '2026-12-27', '2026-12-28'].map((day) => ({ completed_at: new Date(`${day}T12:00:00Z`) }));
    const at = (iso) =>
      createReminders({
        users: { withSwitch: async function* () {}, find: async () => row(person) },
        debates: { activeSince: async () => [user._id], history },
        notifications: parts.notifications,
        practice: {},
        rules: app.context.product.limits.notifications,
        now: () => Date.parse(iso),
      })();
    for (const iso of ['2026-12-27T10:00:00Z', '2026-12-28T08:59:00Z', '2026-12-28T09:05:00Z', '2026-12-28T10:00:00Z'])
      await at(iso);
    const rows = await table('notifications').find({ user_id: user._id, type: 'weekly_progress' }).toArray();
    expect(rows).toMatchObject([{ count: 2, entity_id: '2026-12-21', email_at: null }]);
    expect(id).toBeTruthy();
  });
});

describe('daily challenge, streak and achievements (PRD 24)', () => {
  test('everybody gets the same topic, and one evaluated debate marks the day', async () => {
    const [person, other] = [await inUtc(), await inUtc()];
    const today = await get(person, '/daily', 'daily');
    expect(today).toMatchObject({
      debate_id: null,
      streak: { current: 0 },
      days: [],
      date: localDay(new Date(), 'UTC'),
    });
    expect(today.topic.id).toBe((await get(other, '/daily', 'daily')).topic.id);
    expect(today.topic.sensitivity).toBe('standard');
    const id = await debate(person, { topic: today.topic.id });
    const done = await get(person, '/daily', 'daily');
    expect(done).toMatchObject({
      debate_id: id,
      days: [today.date],
      streak: { current: 1, best: 1, done_today: true },
    });
    expect((await get(other, '/daily', 'daily')).debate_id).toBeNull();
    const { data } = await person.get('/dashboard');
    expect(data.daily.data).toMatchObject({ debate_id: id, streak: { current: 1 }, topic: { id: today.topic.id } });
  });

  test('a debate about something else keeps the streak and not the challenge', async () => {
    const person = await app.person();
    const { topic } = await get(person, '/daily', 'daily');
    const { data } = await person.get('/topics?limit=2');
    await debate(person, { topic: data.topics.find(({ id }) => id !== topic.id).id });
    expect(await get(person, '/daily', 'daily')).toMatchObject({ debate_id: null, streak: { current: 1 } });
  });

  test('the day is when the person finished, not when the report came (STREAK-01)', async () => {
    const person = await inUtc();
    const user = await row(person);
    const day = await app.worker.container.practice.stamp(user, new Date('2026-12-28T23:59:00Z'), undefined);
    expect(day.practice_day).toBe('2026-12-28');
    const id = await debate(person);
    await table('debates').updateOne({ _id: id }, { $set: { practice_day: addDays(localDay(new Date(), 'UTC'), -1) } });
    await parts.statistics.refresh(user._id);
    expect((await get(person, '/daily', 'daily')).streak).toMatchObject({ current: 1, done_today: false });
  });

  test('achievements come once, on the server, and stay', async () => {
    const person = await app.person();
    const unlocked = async () =>
      (await get(person, '/achievements', 'achievement-list')).achievements
        .filter(({ unlocked_at: at }) => at)
        .map(({ code }) => code);
    expect(await unlocked()).toEqual([]);
    const id = await debate(person);
    expect(await unlocked()).toEqual(['first_word']);
    await debate(person, { setup: { ...SOLO, user_position: 'against' } });
    expect(await unlocked()).toEqual(['first_word', 'both_sides']);
    const { _id: userId } = await row(person);
    expect(await table('achievements').countDocuments({ user_id: userId })).toBe(2);
    await person.del(`/debates/${id}`);
    expect(await unlocked()).toEqual(['first_word', 'both_sides']);
  });

  test('an editor plans the days to come, sees the gaps, and leaves a trace', async () => {
    const editor = await app.person();
    await table('users').updateOne({ email: editor.email }, { $set: { role: 'content_editor' } });
    await editor.post('/admin/step-up');
    await editor.post('/admin/step-up', { code: await app.codeFor(editor.email, /admin code/) });
    const before = await editor.get('/admin/daily');
    expect(before.status).toBe(200);
    assertContract('admin-daily-plan', before.data);
    expect(before.data.days).toHaveLength(14);
    expect(before.data.days.every(({ topic }) => topic === null)).toBe(true);
    const { date } = before.data.days[3];
    const put = (path, body) => editor.send('PUT', path, body);
    const topicId = await steps.topic();
    const after = await put(`/admin/daily/${date}`, { topic_id: topicId });
    expect(after.data.days[3].topic.id).toBe(topicId);
    expect(await table('audit_logs').countDocuments({ action: 'daily.schedule', target_id: date })).toBe(1);
    expect((await put('/admin/daily/2020-01-01', { topic_id: topicId })).status).toBe(400);
    expect((await put(`/admin/daily/${date}`, { topic_id: `top_${'0'.repeat(32)}` })).status).toBe(400);
    expect((await put(`/admin/daily/${date}`, { topic_id: null })).data.days[3].topic).toBeNull();
    const nobody = await app.person();
    expect((await nobody.get('/admin/daily')).status).toBe(404);
  });
});

test('a deleted account leaves nothing in the new collections (PRD 53.5)', async () => {
  const person = await app.person();
  const { _id: userId } = await row(person);
  await debate(person);
  const names = ['user_statistics', 'achievements', 'notifications', 'skill_scores'];
  const left = () => Promise.all(names.map((name) => table(name).countDocuments({ user_id: userId })));
  expect((await left()).every((count) => count > 0)).toBe(true);
  await person.post('/users/me/deletion');
  await person.post('/users/me/deletion', { code: await app.codeFor(person.email, /deletion code/) });
  await table('data_requests').updateMany({ user_id: userId }, { $set: { run_after: new Date(0) } });
  await parts.account.queueDueDeletions(REQUEST);
  await until(async () => (await table('users').countDocuments({ _id: userId })) === 0);
  expect(await left()).toEqual([0, 0, 0, 0]);
});

test('the migrations run once, can run twice, and fill in what old rows lack (DATA-01)', async () => {
  const rows = table('notifications');
  await rows.insertOne({
    _id: 'ntf_old',
    user_id: 'nobody',
    type: 'report_ready',
    debate_id: 'dbt_old',
    title: 'Old',
    read_at: null,
    created_at: new Date(),
  });
  await table('debate_evaluations').insertOne({ _id: 'evl_old', status: 'ready', completed_at: new Date(0) });
  await table('debates').insertOne({ _id: 'dbt_old', status: 'completed', ended_at: new Date('2026-05-05T10:00:00Z') });
  await table('usage_events').insertOne({ _id: 'use_old', key: 'stt.trn_old.1', user_ref: 'erased', debate_id: null });
  await rows.createIndex({ debate_id: 1, type: 1 }, { name: 'once' });
  for (const { run } of [...MIGRATIONS, ...MIGRATIONS]) await run(app.db);
  expect(await rows.findOne({ _id: 'ntf_old' })).toMatchObject({ entity_id: 'dbt_old', in_app: true });
  expect((await rows.indexes()).map(({ name }) => name)).not.toContain('once');
  expect((await table('debate_evaluations').findOne({ _id: 'evl_old' })).opened_at).toEqual(new Date(0));
  expect((await table('debates').findOne({ _id: 'dbt_old' })).practice_day).toBe('2026-05-05');
  expect((await table('usage_events').findOne({ _id: 'use_old' })).key).toBe('use_old');
  await table('usage_events').deleteOne({ _id: 'use_old' });
  await rows.deleteOne({ _id: 'ntf_old' });
  await table('debate_evaluations').deleteOne({ _id: 'evl_old' });
  await table('debates').deleteOne({ _id: 'dbt_old' });
  // A new database started without a word, because it has nothing old.
  expect(await migrate(app.db)).toEqual([]);
});
