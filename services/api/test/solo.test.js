import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { assertContract } from '../src/platform/contracts.js';
import { SPEECH, notScored, scored, silence, startDebateAi, transcriptOf } from './debate-ai.js';
import { SOLO, debating, key } from './debate-people.js';
import { until } from './helpers.js';
import { startAccounts } from './people.js';

const REQUEST = `req_${'a'.repeat(32)}`;
let ai;
let app;
let steps;
beforeAll(async () => {
  ai = await startDebateAi();
  app = await startAccounts(12, {
    limits: { otp_per_ip_hour: 10_000 },
    lifecycle: { available_modes: ['solo'] },
    daily: { solo: 50 },
    env: { AI_SERVICE_URL: ai.url },
  });
  steps = debating(app);
});
afterAll(async () => {
  await app.stop();
  await ai.close();
});
const table = (name) => app.db.collection(name);
const sound = (size = 4000) => {
  const bytes = randomBytes(size);
  const body = {
    input_type: 'voice',
    mime_type: 'audio/webm',
    size_bytes: size,
    duration_ms: 15_000,
    checksum: createHash('sha256').update(bytes).digest('hex'),
  };
  return { bytes, body };
};
const put = (upload, bytes) => fetch(upload.url, { method: 'PUT', headers: upload.headers, body: bytes });
/** Record, upload and submit. */
async function speak(person, id, { bytes, body } = sound()) {
  const { data } = await person.post(`/debates/${id}/turns`, body, key());
  expect((await put(data.upload, bytes)).status).toBe(200);
  await person.post(`/debates/${id}/turns/${data.turn.id}/submit`);
  return data.turn.id;
}
const room = async (person, id) => (await person.get(`/debates/${id}/room`)).data;
const turnIn = (person, id, turnId, state) =>
  until(async () => (await room(person, id)).turns.find((turn) => turn.id === turnId && turn.state === state));
const report = (person, id, status) =>
  until(async () => {
    const { data } = await person.get(`/debates/${id}/evaluation`);
    return data?.status === status && data;
  });
const ask = (person, id, checked = true) =>
  person.post(`/debates/${id}/evaluation`, { transcript_checked: checked }, key());
const VOICE = { ...SOLO, input_mode: 'voice' };

describe('Journey 2: a speech becomes a report', () => {
  test('upload, words, correction, report, history, dashboard and progress', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, VOICE);
    const turnId = await speak(person, id);
    await turnIn(person, id, turnId, 'completed');
    assertContract('debate-snapshot', await room(person, id));

    const heard = (await person.get(`/debates/${id}/transcript`)).data;
    assertContract('transcript-view', heard);
    expect(heard).toMatchObject({ original_text: SPEECH, corrected_text: null, needs_check: false, editable: true });
    const [first] = heard.original_segments;
    const fix = { segments: [{ id: first.id, text: first.text.replace('teenagers', 'teens') }] };
    const fixed = (await person.patch(`/debates/${id}/transcript`, fix)).data;
    expect(fixed.original_text).toBe(SPEECH);
    expect(fixed.corrected_text).toContain('teens sleep late');
    expect(fixed.change_ratio).toBeGreaterThan(0);
    expect(fixed.counts_in_progress).toBe(true);

    const asked = await ask(person, id);
    expect(asked.status).toBe(202);
    const done = await report(person, id, 'ready');
    assertContract('evaluation-view', done);
    expect(done).toMatchObject({ overall: 50, level_name: 'Adequate', noise_band: 4, previous: null });
    const sent = ai.to('/evaluate').at(-1).body;
    assertContract('evaluation-request', sent);
    expect(sent.turns[0].text).toContain('teens sleep late');
    expect(JSON.stringify(sent)).not.toMatch(/Asha|beginner/); // EVAL-02

    const { data: debate } = await person.get(`/debates/${id}`);
    expect(debate).toMatchObject({
      status: 'completed',
      end_reason: 'user_ended',
      score: { total: 50, label: 'Adequate' },
    });
    const skills = (await person.get('/analytics/skills')).data;
    assertContract('analytics-skills', skills);
    expect(skills.skills.find(({ skill }) => skill === 'logic')).toMatchObject({
      value: null,
      eligible_scores: 1,
      needed: 2,
    });
    const progress = (await person.get('/analytics/progress')).data;
    assertContract('analytics-progress', progress);
    expect(progress.modes.solo).toMatchObject([{ debate_id: id, overall: 50, counts: true }]);
    const inbox = (await person.get('/notifications')).data;
    assertContract('notification-list', inbox);
    // The report was opened above, and that is as good as reading the message about it.
    expect(inbox).toMatchObject({ unread: 0, notifications: [{ type: 'report_ready', debate_id: id }] });
    expect((await person.post('/notifications/read', { ids: [inbox.notifications[0].id] })).data.unread).toBe(0);
  });

  test('live events tell the real stages, and nothing private is in the queue (JOB-02)', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, SOLO);
    await person.post(`/debates/${id}/turns`, { input_type: 'text', content: SPEECH }, key());
    await ask(person, id);
    await report(person, id, 'ready');
    const events = await until(async () => {
      const all = await app.worker.container.events.after(id, '0-0');
      return all.some(({ event }) => event === 'evaluation.ready') && all;
    });
    expect(events.filter(({ event }) => event === 'evaluation.stage').map(({ data }) => data.stage)).toEqual([
      'reading',
      'checking_evidence',
      'scoring',
      'writing_feedback',
    ]);
    const jobs = await app.worker.container.queues.evaluation.getJobs();
    expect(JSON.stringify(jobs.map(({ data }) => data))).not.toContain('teenagers');
    expect(jobs.at(-1).id).toMatch(/^eval\.dbt_[0-9a-f]{32}\.1\./);
  });
});

describe('turns (TURN-01, TURN-02, UPLOAD-01, UPLOAD-03)', () => {
  test('the same key gives the same turn, another body is refused', async () => {
    const person = await app.person();
    const { id } = await steps.running(person);
    const own = key();
    const body = { input_type: 'text', content: SPEECH };
    const first = await person.post(`/debates/${id}/turns`, body, own);
    assertContract('turn-created', first.data);
    expect(first.data.upload).toBeNull();
    expect((await person.post(`/debates/${id}/turns`, body, own)).data.turn.id).toBe(first.data.turn.id);
    const other = await person.post(`/debates/${id}/turns`, { ...body, content: 'Something else.' }, own);
    expect([other.status, other.error.code]).toEqual([422, 'IDEMPOTENCY_MISMATCH']);
    expect((await person.post(`/debates/${id}/turns`, body)).status).toBe(400);
  });

  test('an address for one upload: random name, exact type, and nothing is paid before the file is there', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, VOICE);
    const { bytes, body } = sound();
    const { data } = await person.post(`/debates/${id}/turns`, body, key());
    assertContract('turn-created', data);
    const url = new URL(data.upload.url);
    expect(url.pathname).toMatch(/\/recordings\/[0-9a-f]{32}\/original$/);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('600');
    expect(data.upload.url).not.toContain(person.id);
    const before = ai.to('/transcribe').length;
    const early = await person.post(`/debates/${id}/turns/${data.turn.id}/submit`);
    expect([early.status, early.error.retryable]).toEqual([400, true]);
    await put(data.upload, bytes.subarray(0, 100));
    expect((await person.post(`/debates/${id}/turns/${data.turn.id}/submit`)).error.code).toBe('UNSUPPORTED_AUDIO');
    expect(ai.to('/transcribe')).toHaveLength(before);
    await put(data.upload, bytes);
    expect((await person.post(`/debates/${id}/turns/${data.turn.id}/submit`)).data.state).toBe('transcribing');
    expect((await person.post(`/debates/${id}/turns/${data.turn.id}/submit`)).status).toBe(200);
    await turnIn(person, id, data.turn.id, 'completed');
    expect(ai.to('/transcribe')).toHaveLength(before + 1);
  });

  test('too long, too large and too much text are refused', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, { ...VOICE, config: { length_minutes: 1 } });
    const send = async (body) => (await person.post(`/debates/${id}/turns`, body, key())).status;
    expect(await send({ ...sound().body, duration_ms: 80_000 })).toBe(400);
    expect(await send({ ...sound().body, size_bytes: 30 * 1024 * 1024 })).toBe(400);
    expect(await send({ input_type: 'text', content: 'x'.repeat(6001) })).toBe(400);
    expect(await send({ input_type: 'text', content: '   ' })).toBe(400);
    expect(await send({ ...sound().body, mime_type: 'text/html' })).toBe(400);
  });

  test('more time: half as long again, fixed when the debate starts (A11Y-08)', async () => {
    const person = await app.person();
    const more = (on) => person.patch('/users/me/settings', { accessibility: { more_time: on } });
    await more(true);
    const debate = await steps.running(person, { ...VOICE, config: { length_minutes: 1 } });
    expect(debate.time_factor).toBe(1.5);
    await more(false);
    const send = async (id, ms) =>
      (await person.post(`/debates/${id}/turns`, { ...sound().body, duration_ms: ms }, key())).status;
    expect(await send(debate.id, 110_000)).toBe(400);
    const before = ai.to('/transcribe').length;
    await turnIn(person, debate.id, await speak(person, debate.id), 'completed');
    expect(ai.to('/transcribe')[before].body.max_seconds).toBe(
      60 * 1.5 + app.context.product.limits.solo.grace_seconds + 5,
    );
    await person.post(`/debates/${debate.id}/abandon`, { version: (await room(person, debate.id)).debate.version });
    const next = await steps.running(await app.person(), { ...VOICE, config: { length_minutes: 1 } });
    expect(next.time_factor).toBe(1);
  });

  test('silence is said plainly, and the next take works', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, VOICE);
    ai.answers.transcribe = silence;
    const turnId = await speak(person, id);
    const failed = await turnIn(person, id, turnId, 'failed');
    expect(failed).toMatchObject({ error_code: 'NO_SPEECH_DETECTED', failed_stage: 'stt', retryable: false });
    ai.answers.transcribe = () => transcriptOf();
    await turnIn(person, id, await speak(person, id), 'completed');
    expect((await room(person, id)).turns).toHaveLength(1);
  });

  test('three takes, and the third is the last (COST-01)', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, VOICE);
    for (let i = 0; i < 3; i += 1) await turnIn(person, id, await speak(person, id), 'completed');
    const more = await person.post(`/debates/${id}/turns`, sound().body, key());
    expect([more.status, more.error.code]).toEqual([429, 'QUOTA_EXCEEDED']);
  });

  test('the same sound twice is paid for once (STT-05)', async () => {
    const person = await app.person();
    const same = sound();
    const before = ai.to('/transcribe').length;
    const { id } = await steps.running(person, VOICE);
    await turnIn(person, id, await speak(person, id, same), 'completed');
    await turnIn(person, id, await speak(person, id, same), 'completed');
    expect(ai.to('/transcribe')).toHaveLength(before + 1);
    const usage = await table('usage_events').find({ debate_id: id }).toArray();
    expect(usage).toMatchObject([{ service: 'stt', status: 'succeeded', calls: 1, units: { seconds: 15 } }]);
    expect(JSON.stringify(usage)).not.toContain(person.id);
  });
});

describe('scores (SCORE-01 to SCORE-04, D-05)', () => {
  const finish = async (person, content = SPEECH) => {
    const { id } = await steps.running(person);
    await person.post(`/debates/${id}/turns`, { input_type: 'text', content }, key());
    await ask(person, id);
    return id;
  };
  test('too short gets words and no number', async () => {
    const person = await app.person();
    ai.answers.evaluate = ({ mode }) => notScored(mode, 'too_short');
    const id = await finish(person, 'Schools should start later because sleep matters.');
    const done = await report(person, id, 'not_scored');
    assertContract('evaluation-view', done);
    expect(done).toMatchObject({ reason: 'too_short', overall: null, criteria: [] });
    expect((await person.get(`/debates/${id}`)).data).toMatchObject({
      status: 'completed',
      end_reason: 'too_short',
      score: null,
    });
    expect((await person.get('/analytics/skills')).data.skills.every(({ eligible_scores: n }) => n === 0)).toBe(true);
    ai.answers.evaluate = ({ mode }) => scored(mode);
  });

  test('numbers that do not add up are never stored; the failure is honest and can be tried again', async () => {
    const person = await app.person();
    ai.answers.evaluate = ({ mode }) => scored(mode, 3, { overall: 80, level_name: 'Strong' });
    const { id } = await steps.running(person);
    await person.post(`/debates/${id}/turns`, { input_type: 'text', content: SPEECH }, key());
    await ask(person, id);
    const row = await until(() => table('debate_evaluations').findOne({ debate_id: id }));
    await until(async () => (await table('usage_events').findOne({ debate_id: id, purpose: 'evaluation' })) !== null);
    await app.worker.container.evaluations.fail(row._id, REQUEST);
    const failed = await report(person, id, 'failed');
    assertContract('evaluation-view', failed);
    expect(failed).toMatchObject({ overall: null, retries_left: 3 });
    const wait = new Date(failed.next_retry_at).getTime() - Date.now();
    expect(wait).toBeGreaterThan(8 * 60_000);
    expect((await person.get(`/debates/${id}`)).data).toMatchObject({ status: 'evaluation_failed', score: null });
    ai.answers.evaluate = ({ mode }) => scored(mode);
    expect((await person.post(`/debates/${id}/evaluation/retry`)).status).toBe(202);
    expect((await report(person, id, 'ready')).overall).toBe(50);
    expect((await person.post(`/debates/${id}/evaluation/retry`)).error.code).toBe('DEBATE_STATE_CONFLICT');
  });

  test('a second attempt inside the band is "about the same" (TRUST-02), and a real change is not', async () => {
    const person = await app.person();
    const first = await finish(person);
    await report(person, first, 'ready');
    const again = async (level) => {
      const { data } = await person.post(`/debates/${first}/repeat`, { switch_side: false }, key());
      const { data: next } = await steps.act(person, 'start', data);
      await person.post(`/debates/${next.id}/turns`, { input_type: 'text', content: SPEECH }, key());
      ai.answers.evaluate = ({ mode }) => scored(mode, level);
      await ask(person, next.id);
      return report(person, next.id, 'ready');
    };
    expect((await again(3)).previous).toMatchObject({
      debate_id: first,
      overall: 50,
      change: 'same',
      comparable: true,
    });
    expect((await again(4)).previous).toMatchObject({ attempt_number: 2, change: 'up' });
    ai.answers.evaluate = ({ mode }) => scored(mode);
  });

  test('fair or not (REP-04)', async () => {
    const person = await app.person();
    const id = await finish(person);
    await report(person, id, 'ready');
    const { data } = await person.post(`/debates/${id}/evaluation/feedback`, {
      fair: false,
      reason: 'It missed my point.',
      share: true,
    });
    expect(data.feedback).toEqual({ fair: false, reason: 'It missed my point.', shared: true });
    expect(await table('debate_evaluations').findOne({ debate_id: id })).toMatchObject({ needs_review: true });
  });

  test('words that were hard to hear must be read first', async () => {
    const person = await app.person();
    ai.answers.transcribe = () => transcriptOf(SPEECH, 0.4);
    const { id } = await steps.running(person, VOICE);
    await turnIn(person, id, await speak(person, id), 'completed');
    ai.answers.transcribe = () => transcriptOf();
    expect((await person.get(`/debates/${id}/transcript`)).data.needs_check).toBe(true);
    const refused = await ask(person, id, false);
    expect(refused.error.details).toEqual([{ field: 'transcript_checked', issue: 'needed' }]);
    await ask(person, id, true);
    await report(person, id, 'ready');
    expect(ai.to('/evaluate').at(-1).body.stt_confidence).toBeNull();
  });

  test('a debate that was given up still gives a report (LIFE-04)', async () => {
    const person = await app.person();
    const { id } = await steps.running(person);
    await person.post(`/debates/${id}/turns`, { input_type: 'text', content: SPEECH }, key());
    await steps.force(id, { status: 'abandoned' });
    expect((await person.get(`/debates/${id}`)).data.report_possible).toBe(true);
    await ask(person, id);
    await report(person, id, 'ready');
  });
});

describe('recordings (STORE-01 to STORE-03, Journey 11)', () => {
  const kept = { ...VOICE, keep_audio: true };
  test('without consent the sound is gone once the words are confirmed', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, VOICE);
    await turnIn(person, id, await speak(person, id), 'completed');
    expect((await person.get(`/debates/${id}/recordings`)).data.recordings).toHaveLength(1);
    await ask(person, id);
    expect((await person.get(`/debates/${id}/recordings`)).data.recordings).toEqual([]);
    const row = await table('recordings').findOne({ debate_id: id });
    expect(row.status).toBe('deleted');
    expect(app.storage.objects.has(row.object_key)).toBe(false);
  });

  test('kept sound has an end date, plays for its owner only, and can be deleted', async () => {
    const [person, other] = [await app.person(), await app.person()];
    const { id } = await steps.running(person, kept);
    await turnIn(person, id, await speak(person, id), 'completed');
    await ask(person, id);
    const { data } = await person.get(`/debates/${id}/recordings`);
    assertContract('recording-list', data);
    const [{ id: recording, delete_after: end }] = data.recordings;
    expect(Math.round((new Date(end).getTime() - Date.now()) / 86_400_000)).toBe(30);
    const access = await person.get(`/recordings/${recording}/access`);
    assertContract('recording-access', access.data);
    expect((await fetch(access.data.url)).status).toBe(200);
    expect((await fetch(access.data.url, { headers: { range: 'bytes=0-9' } })).status).toBe(206);
    for (const [method, path] of [
      ['GET', `/recordings/${recording}/access`],
      ['DELETE', `/recordings/${recording}`],
    ]) {
      expect((await other.send(method, path)).status).toBe(404);
      expect((await app.browser().send(method, path)).status).toBe(401);
    }
    expect((await person.del(`/recordings/${recording}`)).data).toEqual({ id: recording, status: 'deleted' });
    expect((await person.get(`/recordings/${recording}/access`)).status).toBe(404);
  });

  test('the sweeper deletes what is due and nothing else', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, kept);
    await turnIn(person, id, await speak(person, id), 'completed');
    await app.worker.container.recordings.sweep();
    expect((await table('recordings').findOne({ debate_id: id })).status).toBe('ready');
    await table('recordings').updateOne({ debate_id: id }, { $set: { delete_after: new Date(0) } });
    await app.worker.container.recordings.sweep();
    expect((await table('recordings').findOne({ debate_id: id })).status).toBe('deleted');
  });

  test('a shorter time says first how many it deletes', async () => {
    const person = await app.person();
    const { id } = await steps.running(person, kept);
    await turnIn(person, id, await speak(person, id), 'completed');
    await table('recordings').updateOne(
      { debate_id: id },
      { $set: { created_at: new Date(Date.now() - 10 * 86_400_000) } },
    );
    const refused = await person.patch('/users/me/settings', { privacy: { audio_retention: '7' } });
    expect(refused.error.details[0].issue).toBe('deletes:1');
    expect(
      (await person.patch('/users/me/settings', { privacy: { audio_retention: '7' }, confirm_deletes: 1 })).status,
    ).toBe(200);
    await app.worker.container.recordings.sweep();
    expect((await table('recordings').findOne({ debate_id: id })).status).toBe('deleted');
  });
});

test('deleting an account leaves no word, sound or score behind; cost records lose the person (PRD 53.5)', async () => {
  const person = await app.person();
  const { id } = await steps.running(person, { ...VOICE, keep_audio: true });
  await turnIn(person, id, await speak(person, id), 'completed');
  await ask(person, id);
  await report(person, id, 'ready');
  const { object_key: object } = await table('recordings').findOne({ debate_id: id });
  await app.worker.container.queues.media.pause();
  await person.post('/users/me/deletion');
  await person.post('/users/me/deletion', { code: await app.codeFor(person.email, /deletion code/) });
  await table('data_requests').updateMany({}, { $set: { run_after: new Date(0) } });
  await app.worker.container.account.queueDueDeletions(REQUEST);
  await app.mailTo(person.email, /is deleted/);
  await app.worker.container.queues.media.resume();
  const names = [
    'debates',
    'debate_turns',
    'transcripts',
    'recordings',
    'debate_evaluations',
    'skill_scores',
    'notifications',
    'usage_events',
  ];
  for (const name of names) {
    const rows = JSON.stringify(await table(name).find().toArray());
    expect([name, rows.includes(id), rows.includes(person.id)]).toEqual([name, false, false]);
  }
  expect(app.storage.objects.has(object)).toBe(false);
  expect(await table('usage_events').countDocuments({ user_ref: 'erased' })).toBe(2);
});
