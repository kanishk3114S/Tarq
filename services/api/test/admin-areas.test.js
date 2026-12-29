import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { importCalibration } from '../src/commands/import-calibration.js';
import { setRole } from '../src/commands/set-role.js';
import { assertContract } from '../src/platform/contracts.js';
import { userRef } from '../src/platform/user-ref.js';
import { SPEECH, startDebateAi } from './debate-ai.js';
import { DUO, GROUP, SOLO, debating, key } from './debate-people.js';
import { until } from './helpers.js';
import { startAccounts } from './people.js';

const VOICE = 'admin-voice';
const UNFAIR = 'It missed the example about my school.';
const REASON = 'Checked with the team';
let ai;
let app;
let steps;
let admin;
beforeAll(async () => {
  ai = await startDebateAi();
  app = await startAccounts(17, {
    limits: { otp_per_ip_hour: 10_000, otp_cooldown_seconds: 1 },
    lifecycle: { available_modes: ['solo', 'duo', 'group'] },
    daily: { solo: 50, duo: 50, group: 50 },
    voices: [VOICE, 'another-voice'],
    env: { AI_SERVICE_URL: ai.url },
  });
  steps = debating(app);
  admin = await staff('admin');
});
afterAll(async () => {
  await app.stop();
  await ai.close();
});

const table = (name) => app.db.collection(name);
const refOf = (id) => userRef(id, app.context.config.userRefSecret);
const newestAudit = () => table('audit_logs').findOne({}, { sort: { _id: -1 } });
async function staff(role) {
  const person = await app.person();
  await setRole(app.db, person.email, role);
  await person.post('/admin/step-up');
  await person.post('/admin/step-up', { code: await app.codeFor(person.email, /admin code/) });
  return person;
}
/** The worker keeps what it read for up to 30 seconds. */
async function set(name, on) {
  const answer = await admin.send('PUT', `/admin/switches/${name}`, { on, reason: REASON });
  expect(answer.status).toBe(200);
  assertContract('admin-switch-list', answer.data);
  await app.worker.container.switches.list();
}
async function report(person, changes = {}) {
  const debate = await steps.running(person, SOLO);
  await person.post(`/debates/${debate.id}/turns`, { input_type: 'text', content: SPEECH }, key());
  await person.post(`/debates/${debate.id}/evaluation`, { transcript_checked: true }, key());
  await until(async () => (await table('debates').findOne({ _id: debate.id })).status === 'completed');
  await person.post(`/debates/${debate.id}/evaluation/feedback`, { fair: false, reason: UNFAIR, ...changes });
  return { id: debate.id, evaluation: await table('debate_evaluations').findOne({ debate_id: debate.id }) };
}

describe('who may enter', () => {
  const nobody = '0'.repeat(24);
  const ROUTES = [
    ['POST', '/admin/users/search', { q: 'a@example.com' }],
    ['GET', `/admin/users/${nobody}`],
    ['POST', '/admin/users/resend', { email: 'a@example.com' }],
    ['POST', `/admin/users/${nobody}/action`, { action: 'suspend', reason: REASON }],
    ['GET', '/admin/reviews'],
    ['GET', `/admin/reviews/evl_${'0'.repeat(32)}`],
    ['POST', `/admin/reviews/evl_${'0'.repeat(32)}/resolve`, { note: REASON }],
    ['GET', '/admin/jobs'],
    ['POST', '/admin/jobs/retry', { queue: 'turn', id: 'x' }],
    ['POST', '/admin/jobs/discard', { queue: 'turn', id: 'x', reason: REASON }],
    ['GET', '/admin/spend'],
    ['PUT', '/admin/spend/caps', { per_debate_ceiling_inr: 1, global_daily_cap_inr: 1, reason: REASON }],
    ['GET', '/admin/switches'],
    ['PUT', '/admin/switches/tts', { on: false, reason: REASON }],
    ['GET', '/admin/evaluator'],
    ['POST', '/admin/evaluator/activate', { version: 'x', reason: REASON }],
  ];
  let people;
  beforeAll(async () => {
    const locked = await app.person();
    await setRole(app.db, locked.email, 'admin');
    people = { visitor: app.browser(), person: await app.person(), editor: await staff('content_editor'), locked };
  });
  test.each(ROUTES)('%s %s is for an admin with a code only', async (method, path, body) => {
    const status = async (who) => (await people[who].send(method, path, body)).status;
    expect([await status('visitor'), await status('person'), await status('editor'), await status('locked')]).toEqual([
      401, 404, 404, 403,
    ]);
    const answer = await admin.send(method, path, body);
    expect([200, 400, 404]).toContain(answer.status);
    if (path.endsWith('/tts')) await set('tts', true);
    if (path.endsWith('/caps'))
      await admin.send('PUT', path, { per_debate_ceiling_inr: 40, global_daily_cap_inr: null, reason: REASON });
  });
});

describe('users (PRD 26)', () => {
  const act = (id, action, reason = REASON) => admin.post(`/admin/users/${id}/action`, { action, reason });

  test('a search needs the whole address, id or username, and shows nothing they said', async () => {
    const person = await app.person();
    await report(person);
    const { username } = await table('users').findOne({ email: person.email });
    for (const query of [person.email, person.email.toUpperCase(), person.id, username]) {
      const { data } = await admin.post('/admin/users/search', { q: query });
      assertContract('admin-user-search', data);
      expect(data.users.map(({ id }) => id)).toEqual([person.id]);
    }
    expect((await admin.post('/admin/users/search', { q: 'example.com' })).data.users).toEqual([]);
    const { data } = await admin.get(`/admin/users/${person.id}`);
    assertContract('admin-user', data);
    expect(data).toMatchObject({ email: person.email, debates: { solo: 1, duo: 0, group: 0 }, sessions: 1 });
    expect(data.usage.map(({ purpose }) => purpose)).toContain('evaluation');
    const { topic } = await table('debates').findOne({ user_id: (await table('users').findOne({ username }))._id });
    const all = JSON.stringify(data);
    for (const secret of [topic.title, 'teenagers sleep late', 'A clear position', UNFAIR, 'dbt_', 'evl_', 'overall'])
      expect(all).not.toContain(secret);
  });

  test('an admin cannot reach the words, the report or the sound of somebody else', async () => {
    const person = await app.person();
    const { id } = await report(person, { share: true });
    for (const path of ['', '/evaluation', '/turns', '/recordings', '/map'])
      expect((await admin.get(`/debates/${id}${path}`)).status, path).toBe(404);
  });

  test('suspend ends every session, bringing back opens the door, and both are written down', async () => {
    const person = await app.person();
    expect((await act(person.id, 'suspend', 'x')).status).toBe(400);
    expect((await act(person.id, 'suspend')).data.status).toBe('suspended');
    expect((await person.get('/users/me')).error.code).toBe('ACCOUNT_SUSPENDED');
    expect((await person.post('/auth/refresh')).status).toBe(401);
    expect((await act(person.id, 'suspend')).error.details[0].issue).toBe('wrong_status');
    expect((await act(person.id, 'delete')).error.details[0].issue).toBe('wrong_status');
    expect((await act(person.id, 'unsuspend')).data.status).toBe('active');
    const entries = await table('audit_logs')
      .find({ target_id: refOf(person.id) })
      .toArray();
    expect(entries.map(({ action, after }) => [action, after.reason])).toEqual([
      ['user.suspend', REASON],
      ['user.unsuspend', REASON],
    ]);
    expect(JSON.stringify(entries)).not.toContain(person.email);
    expect(JSON.stringify(entries)).not.toContain(person.id);
  });

  test('a deletion keeps the seven days and tells the person', async () => {
    const person = await app.person();
    expect((await act(person.id, 'delete')).data).toMatchObject({
      status: 'deleting',
      health: { requests: [{ type: 'deletion', status: 'scheduled' }] },
    });
    await app.mailTo(person.email, /delet/i);
    expect(await table('users').findOne({ email: person.email })).not.toBeNull();
    expect(await newestAudit()).toMatchObject({ action: 'user.delete', target_id: refOf(person.id) });
  });

  test('nobody does this to themselves or to another admin', async () => {
    const other = await staff('admin');
    expect((await act(admin.id, 'suspend')).error.details[0].issue).toBe('yourself');
    expect((await act(other.id, 'delete')).error.details[0].issue).toBe('admin');
  });

  test('a code is sent again only while a sign-up waits for it', async () => {
    const email = app.newEmail();
    const visitor = app.browser();
    const { data } = await visitor.post('/auth/register', app.form(email));
    const first = await app.codeFor(email);
    expect((await admin.post('/admin/users/search', { q: email })).data).toEqual({ users: [], waiting_for_code: true });
    const before = app.mail.messages.length;
    await until(async () => (await admin.post('/admin/users/resend', { email })).status === 202, { interval: 300 });
    const code = await app.codeFor(email, /code/, before);
    expect(code === first).toBe(false);
    const body = { registration_id: data.registration_id, code };
    expect((await visitor.post('/auth/verify-email', body)).status).toBe(200);
    expect((await admin.post('/admin/users/resend', { email })).status).toBe(404);
    expect(JSON.stringify(await table('audit_logs').find({ action: 'registration.resend' }).toArray())).not.toContain(
      email,
    );
  });
});

describe('reports called unfair (REP-04)', () => {
  test('what was said shows only where the person shared it, and each look is written down', async () => {
    const [open, closed] = [await app.person(), await app.person()];
    const [shared, unshared] = [await report(open, { share: true }), await report(closed)];
    const { data } = await admin.get('/admin/reviews');
    assertContract('admin-review-list', data);
    const row = (id) => data.reviews.find((item) => item.id === id);
    expect(row(shared.evaluation._id)).toMatchObject({ shared: true, reason: UNFAIR, mode: 'solo' });
    expect(row(unshared.evaluation._id)).toMatchObject({ shared: false, reason: UNFAIR });
    expect(JSON.stringify(data)).not.toContain('teenagers sleep late');

    expect((await admin.get(`/admin/reviews/${unshared.evaluation._id}`)).status).toBe(404);
    const detail = await admin.get(`/admin/reviews/${shared.evaluation._id}`);
    assertContract('admin-review', detail.data);
    expect(detail.data.turns[0].content).toBe(SPEECH);
    expect(JSON.stringify(detail.data)).not.toContain(open.email);
    expect(await newestAudit()).toMatchObject({ action: 'review.read', target_id: shared.evaluation._id });

    const done = await admin.post(`/admin/reviews/${shared.evaluation._id}/resolve`, { note: 'The judge was right.' });
    expect(done.data.reviews.some(({ id }) => id === shared.evaluation._id)).toBe(false);
    expect((await admin.get(`/admin/reviews/${shared.evaluation._id}`)).status).toBe(404);
  });
});

describe('failed jobs (JOB-05)', () => {
  const failed = async (id) => {
    const queue = app.api.container.queues.evaluation;
    await queue.add(
      'nonsense',
      { request_id: `req_${'a'.repeat(32)}`, resource_id: `evl_${id}` },
      { jobId: id, attempts: 1 },
    );
    await until(async () => (await queue.getJob(id))?.isFailed());
  };
  test('shows ids and codes, never a message or a payload, and needs a reason to discard', async () => {
    await failed('nobody-1');
    const { data } = await admin.get('/admin/jobs');
    assertContract('admin-job-list', data);
    const job = data.jobs.find(({ id }) => id === 'nobody-1');
    expect(job).toMatchObject({ queue: 'evaluation', name: 'nonsense' });
    expect(job.code).toMatch(/^[A-Z_]+$/);
    const target = { queue: 'evaluation', id: 'nobody-1' };
    expect((await admin.post('/admin/jobs/discard', target)).status).toBe(400);
    const gone = await admin.post('/admin/jobs/discard', { ...target, reason: REASON });
    expect(gone.data.jobs.some(({ id }) => id === 'nobody-1')).toBe(false);
    expect(await newestAudit()).toMatchObject({
      action: 'job.discard',
      target_id: 'evaluation:nobody-1',
      after: { reason: REASON },
    });
    expect((await admin.post('/admin/jobs/discard', { ...target, reason: REASON })).status).toBe(404);
  });
  test('runs one again', async () => {
    await failed('nobody-2');
    expect((await admin.post('/admin/jobs/retry', { queue: 'evaluation', id: 'nobody-2' })).status).toBe(200);
    expect(await newestAudit()).toMatchObject({ action: 'job.retry', target_id: 'evaluation:nobody-2' });
    await until(async () => (await app.api.container.queues.evaluation.getJob('nobody-2')).attemptsMade === 2);
  });
});

describe('switches (PRD 26, FAIL-02)', () => {
  afterEach(async () => {
    const { data } = await admin.get('/admin/switches');
    for (const { key: name, on } of data.switches) if (!on) await set(name, true);
  });
  const issueOf = (answer) => [answer.error.code, answer.error.details[0].issue];

  test('a mode off: the setup says so, a start costs nothing, and what runs goes on', async () => {
    const [person, busy] = [await app.person(), await app.person()];
    const running = await steps.running(busy, SOLO);
    const draft = await steps.draft(person, SOLO);
    await set('mode_solo', false);
    const { data } = await person.get('/debates/setup');
    assertContract('debate-setup', data);
    expect([data.modes.solo.available, data.modes.solo.reason]).toEqual([false, 'paused']);
    expect(data.modes.duo.available).toBe(true);
    expect(issueOf(await steps.act(person, 'start', draft))).toEqual(['MODE_DISABLED', 'mode_paused']);
    const turn = await busy.post(`/debates/${running.id}/turns`, { input_type: 'text', content: SPEECH }, key());
    expect(turn.status).toBe(201);
    await set('mode_solo', true);
    expect((await steps.act(person, 'start', draft)).status).toBe(200);
  });

  test('registrations off: nobody new, everybody else as always', async () => {
    const person = await app.person();
    await set('registrations', false);
    const answer = await app.browser().post('/auth/register', app.form(app.newEmail()));
    expect(issueOf(answer)).toEqual(['SERVICE_UNAVAILABLE', 'registrations_paused']);
    expect((await person.get('/users/me')).status).toBe(200);
  });

  test('own topics off', async () => {
    const person = await app.person();
    await set('custom_topics', false);
    expect((await person.get('/debates/setup')).data.custom_topics).toBe(false);
    const answer = await person.post('/topics/custom/check', { text: 'Should schools start later?', language: 'en' });
    expect(issueOf(answer)).toEqual(['SERVICE_UNAVAILABLE', 'custom_topics_paused']);
  });

  test('voices off: the answer still comes, in writing', async () => {
    const person = await app.person();
    const setup = { ...DUO, config: { ...DUO.config, voice: VOICE } };
    await set('tts', false);
    expect((await person.get('/debates/setup')).data.voices).toBe(false);
    const debate = await steps.running(person, setup);
    await until(() => table('debate_turns').findOne({ debate_id: debate.id, participant: 'opponent', state: 'ready' }));
    expect(ai.to('/duo/').at(-1).body.voice).toBeNull();
    await until(() => table('debate_turns').findOne({ debate_id: debate.id, audio_status: 'unavailable' }));
  });

  test('a provider off: nothing is asked of it, and no debate starts that could not go on', async () => {
    const person = await app.person();
    const draft = await steps.draft(person, DUO);
    const { data } = await admin.get('/admin/switches');
    const used = data.switches.find(({ uses }) => uses.includes('opponent'));
    await set(used.key, false);
    const before = ai.calls.length;
    expect(issueOf(await steps.act(person, 'start', draft))).toEqual(['SERVICE_UNAVAILABLE', 'provider_paused']);
    expect(ai.calls).toHaveLength(before);
    expect((await admin.send('PUT', '/admin/switches/unknown', { on: true, reason: REASON })).status).toBe(404);
  });

  test('a change is written down once, with the reason', async () => {
    await set('mode_group', false);
    expect(await newestAudit()).toMatchObject({
      action: 'switch.set',
      target_id: 'mode_group',
      before: { value: true },
      after: { value: false, reason: REASON },
    });
    const count = await table('audit_logs').countDocuments();
    await set('mode_group', false);
    expect(await table('audit_logs').countDocuments()).toBe(count);
  });
});

describe('spending (PRD 56.3)', () => {
  const caps = async (ceiling, daily) => {
    const body = { per_debate_ceiling_inr: ceiling, global_daily_cap_inr: daily, reason: REASON };
    const answer = await admin.send('PUT', '/admin/spend/caps', body);
    expect(answer.status).toBe(200);
    assertContract('admin-spend', answer.data);
    await app.worker.container.switches.list();
    await app.worker.container.spend.report();
    return answer.data;
  };
  /** Rupees that this debate cost, on top of what the stand-in counts. */
  const paid = (debate, rupees, user = 'f'.repeat(64)) =>
    table('usage_events').insertOne({
      ...{ _id: `use_${crypto.randomUUID()}`, key: crypto.randomUUID(), service: 'llm', purpose: 'opponent' },
      ...{ provider: 'paid', model: 'm', units: 1, unit: 'input_tokens', calls: 1, status: 'ok', latency_ms: 1 },
      ...{ user_ref: user, debate_id: debate, created_at: new Date() },
      cost_micros: Math.round((rupees / app.context.product.prices.inr_per_usd) * 1_000_000),
    });
  afterAll(() => caps(40, null));

  test('counts by provider, mode and share of people, without a name', async () => {
    const person = await app.person();
    const debate = await steps.running(person, DUO);
    await paid(debate.id, 12, refOf(person.id));
    const { today } = await caps(40, null);
    expect(today.providers.find(({ provider }) => provider === 'paid').cost_inr).toBeCloseTo(12, 1);
    expect(today.modes.find(({ mode }) => mode === 'duo').cost_inr).toBeCloseTo(12, 1);
    expect(today.people.highest_inr).toBeCloseTo(12, 1);
    expect(JSON.stringify(today)).not.toContain(refOf(person.id));
  });

  test('from alert to saving to full: nobody starts, what runs goes on', async () => {
    const [person, busy] = [await app.person(), await app.person()];
    const [running, draft] = [await steps.running(busy, SOLO), await steps.draft(person, SOLO)];
    await paid(running.id, 20);
    const spent = (await caps(40, 1_000_000)).today.total.cost_inr;
    expect((await caps(40, spent / 0.75)).stage).toBe('alert');
    expect((await caps(40, spent / 0.95)).stage).toBe('saving');
    expect((await person.get('/debates/setup')).data.modes.duo.defaults.input_mode).toBe('text');
    expect((await caps(40, spent / 2)).stage).toBe('full');
    const { data } = await person.get('/debates/setup');
    assertContract('debate-setup', data);
    expect(data.modes.solo).toMatchObject({ available: false, reason: 'full' });
    const refused = await steps.act(person, 'start', draft);
    expect([refused.status, refused.error.code, refused.error.details[0].issue]).toEqual([
      503,
      'CAPACITY_REACHED',
      'spend_full',
    ]);
    const turn = await busy.post(`/debates/${running.id}/turns`, { input_type: 'text', content: SPEECH }, key());
    expect(turn.status).toBe(201);
    await caps(40, null);
    expect((await steps.act(person, 'start', draft)).status).toBe(200);
  });

  test('GROUP goes quiet first', async () => {
    const person = await app.person();
    await paid(null, 20);
    const spent = (await caps(40, null)).today.total.cost_inr;
    await caps(40, spent / 0.95);
    const debate = await steps.running(person, { ...GROUP, config: { ...GROUP.config, agent_voice: true } });
    await person.get(`/debates/${debate.id}/room`);
    await until(() => ai.to('/group/next').length > 0);
    expect(ai.to('/group/next').at(-1).body.voices).toBeNull();
    await caps(40, null);
  });

  test('a debate that cost all it may ends after the round that runs', async () => {
    const person = await app.person();
    await caps(5, null);
    const debate = await steps.running(person, DUO);
    const replies = (count) =>
      until(async () => {
        const rows = { debate_id: debate.id, participant: 'opponent', state: 'ready' };
        return (await table('debate_turns').countDocuments(rows)) >= count;
      });
    await replies(1);
    await paid(debate.id, 6);
    await person.post(`/debates/${debate.id}/turns`, { input_type: 'text', content: SPEECH }, key());
    await until(async () => (await person.get(`/debates/${debate.id}/room`)).data.live.phase === 'closing');
  });
});

describe('evaluator versions (TRUST-01, TRUST-03)', () => {
  const activate = (version) => admin.post('/admin/evaluator/activate', { version, reason: REASON });
  const issueOf = (answer) => answer.error.details[0].issue;
  const calibration = (id, passed = true) => ({
    evaluator_version: id,
    dataset: 'starter.v1.jsonl',
    items: 12,
    runs_per_item: 5,
    noise_band: 6,
    gates: { side_gap: { value: passed ? 1 : 9, limit: 3, passed } },
  });

  test('activate needs a calibration with every gate, and a roll back changes who writes', async () => {
    const { data } = await admin.get('/admin/evaluator');
    assertContract('admin-evaluator-list', data);
    const newest = data.in_use;
    const earlier = newest.replace('.w2.', '.w1.');
    expect(data.in_use_is_active).toBe(false);
    expect((await activate('r9.j9.w9.s9.nothing')).status).toBe(404);
    expect(issueOf(await activate(newest))).toBe('not_calibrated');
    const save = (report) => importCalibration(app.db.useDb(app.db.name), report, app.context.product);
    await save(calibration(newest, false));
    expect(issueOf(await activate(newest))).toBe('gates_open');
    await save(calibration(earlier));
    await save(calibration(newest));
    await save(calibration(newest.replace('r1.', 'r7.')));
    expect(issueOf(await activate(newest.replace('r1.', 'r7.')))).toBe('cannot_run');
    await expect(save({ ...calibration(newest), stand_in: true })).rejects.toThrow('stand-in');

    expect((await activate(earlier)).data).toMatchObject({ in_use: earlier, in_use_is_active: true });
    await report(await app.person());
    expect(ai.to('/evaluate').at(-1).body.writer_prompt).toBe(1);
    const after = (await activate(newest)).data;
    assertContract('admin-evaluator-list', after);
    expect(after.versions.filter(({ status }) => status === 'active').map(({ id }) => id)).toEqual([newest]);
    expect(after.versions.find(({ id }) => id === newest)).toMatchObject({ noise_band: 6, in_use: true });
    await report(await app.person());
    expect(ai.to('/evaluate').at(-1).body.writer_prompt).toBe(2);

    expect((await activate(earlier)).data.in_use).toBe(earlier);
    expect(await newestAudit()).toMatchObject({
      action: 'evaluator.roll_back',
      target_id: earlier,
      before: { active: newest },
      after: { active: earlier, reason: REASON },
    });
  });
});
