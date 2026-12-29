import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { assertContract } from '../src/platform/contracts.js';
import { pointsOf } from '../src/modules/evaluations/fairness.js';
import { SPEECH, scored, silence, startDebateAi, transcriptOf } from './debate-ai.js';
import { SOLO, debating, key } from './debate-people.js';
import { until } from './helpers.js';
import { startAccounts } from './people.js';

const BETTER = 'A later start helps because pupils sleep longer. For example, my school tried it and marks went up.';
const [FIRST, SECOND, THIRD] = SPEECH.split(/(?<=\.) /);
const quote = (text, number) => ({
  ...{ segment_id: `U1.${number}`, text, turn_id: 'U1', start_ms: null, end_ms: null },
});
const weak = (id, text, number, criterion) => ({
  unit_id: id,
  quote: quote(text, number),
  criterion,
  weakness_type: 'unsupported_claim',
  weakness: 'No example is given.',
  why_it_matters: 'Nobody has to believe it.',
  stronger_version: `${text} For example, [add one].`,
  label: 'AI suggestion',
});
const base = scored('solo');
const report = {
  ...base.report,
  weakest: [weak('a1', FIRST, 1, 'evidence'), weak('a2', SECOND, 2, 'logic'), weak('a3', THIRD, 3, 'clarity')],
};

let ai;
let app;
let steps;
let answers;
beforeAll(async () => {
  ai = await startDebateAi();
  answers = { ...ai.answers };
  app = await startAccounts(8, {
    limits: { otp_per_ip_hour: 10_000 },
    lifecycle: { available_modes: ['solo', 'duo'] },
    daily: { solo: 50 },
    env: { AI_SERVICE_URL: ai.url },
  });
  steps = debating(app);
});
afterAll(async () => {
  await app.stop();
  await ai.close();
});
beforeEach(() => Object.assign(ai.answers, answers, { evaluate: ({ mode }) => scored(mode, 3, { report }) }));

const table = (name) => app.db.collection(name);
const completed = (id) =>
  until(async () => (await table('debates').findOne({ _id: id })).status === 'completed', { timeout: 15_000 });
async function speak(person, draft) {
  const started = await steps.act(person, 'start', draft);
  expect(started.status).toBe(200);
  await person.post(`/debates/${draft.id}/turns`, { input_type: 'text', content: SPEECH }, key());
  const asked = await person.post(`/debates/${draft.id}/evaluation`, { transcript_checked: true }, key());
  expect(asked.status).toBe(202);
  await completed(draft.id);
  return draft.id;
}
const debate = async (person, setup = SOLO) => speak(person, await steps.draft(person, setup));
const list = async (person, id) => {
  const { status, data } = await person.get(`/debates/${id}/repairs`);
  expect(status).toBe(200);
  assertContract('repair-list', data);
  return data;
};
const write = (person, id, content = BETTER, unit = 'a1', own = key()) =>
  person.post(`/debates/${id}/repairs`, { argument_unit_id: unit, input_type: 'text', content }, own);
const newest = async (person, id, unit = 'a1') =>
  (await list(person, id)).arguments.find(({ unit_id: item }) => item === unit).attempts.at(-1);
const settled = async (person, id, unit) => {
  let found;
  await until(async () => ['done', 'failed'].includes((found = await newest(person, id, unit))?.state), {
    timeout: 15_000,
  });
  return found;
};
const sound = () => {
  const bytes = randomBytes(4000);
  const checksum = createHash('sha256').update(bytes).digest('hex');
  return {
    bytes,
    body: {
      ...{ argument_unit_id: 'a1', input_type: 'voice', mime_type: 'audio/webm' },
      ...{ size_bytes: 4000, duration_ms: 20_000, checksum },
    },
  };
};
async function record(person, id) {
  const { bytes, body } = sound();
  const { status, data } = await person.post(`/debates/${id}/repairs`, body, key());
  expect(status).toBe(201);
  assertContract('repair-created', data);
  expect(data.repair.state).toBe('uploading');
  await fetch(data.upload.url, { method: 'PUT', headers: data.upload.headers, body: bytes });
  const sent = await person.post(`/debates/${id}/repairs/${data.repair.id}/submit`);
  expect(sent.status).toBe(200);
  return data.repair.id;
}

describe('the Repair Round (REPAIR-01 to REPAIR-04)', () => {
  test('the suggestion waits for the first try, and the score never moves', async () => {
    const person = await app.person();
    const id = await debate(person);
    const before = await table('debate_evaluations').findOne({ debate_id: id });
    const fresh = await list(person, id);
    expect(fresh.left_today).toBe(5);
    expect(fresh.arguments.map((item) => [item.unit_id, item.left, item.stronger_version])).toEqual([
      ['a1', 3, null],
      ['a2', 3, null],
      ['a3', 3, null],
    ]);

    const made = await write(person, id);
    expect(made.status).toBe(201);
    assertContract('repair-created', made.data);
    expect(made.data).toMatchObject({ upload: null, repair: { state: 'judging', attempt: 1, level_before: null } });
    expect(await settled(person, id)).toMatchObject({ level_before: 2, level_after: 3, landed: true, text: BETTER });

    const { body } = ai.to('/repair').at(-1);
    assertContract('repair-request', body);
    expect(body).toMatchObject({ criterion: 'evidence', quote: FIRST, attempt: BETTER, before_level: null });
    expect(JSON.stringify(body)).not.toMatch(/Asha|beginner|overall/);

    const after = await list(person, id);
    expect(after.arguments[0]).toMatchObject({ left: 2, stronger_version: expect.stringContaining('[add one]') });
    expect(after.arguments[1].stronger_version).toBeNull();
    expect(after.left_today).toBe(4);
    const stored = await table('debate_evaluations').findOne({ debate_id: id });
    const lasting = ({ result, status, evaluator_version, completed_at }) => ({
      ...{ result, status, evaluator_version, completed_at },
    });
    expect(lasting(stored)).toEqual(lasting(before));
    expect((await person.get(`/debates/${id}`)).data.score.total).toBe(50);
  });

  test('it counts: repairs landed, the day, the achievement and the numbers rebuilt', async () => {
    const person = await app.person();
    const id = await debate(person);
    await write(person, id);
    await settled(person, id);
    const { data } = await person.get('/analytics/practice');
    assertContract('analytics-practice', data);
    expect(data.repairs_landed).toBe(1);
    const { achievements } = (await person.get('/achievements')).data;
    expect(achievements.find(({ code }) => code === 'repair_1').unlocked_at).not.toBeNull();
    const { _id: userId } = await table('users').findOne({ email: person.email });
    expect(await app.worker.container.statistics.problems(userId)).toEqual([]);
    const usage = await table('usage_events').findOne({ debate_id: id, purpose: 'repair' });
    expect(usage).toMatchObject({ status: 'succeeded', calls: 1 });
  });

  test('three tries for one argument, five in a day, and the first level stays the first level', async () => {
    const person = await app.person();
    const id = await debate(person);
    for (const attempt of [1, 2, 3]) {
      const { status, data } = await write(person, id, `${BETTER} Try ${attempt}.`);
      expect([status, data.repair.attempt]).toEqual([201, attempt]);
      await settled(person, id);
    }
    expect(ai.to('/repair').at(-1).body.before_level).toBe(2);
    const fourth = await write(person, id);
    expect([fourth.status, fourth.error.code]).toEqual([429, 'QUOTA_EXCEEDED']);
    for (const unit of ['a2', 'a3']) {
      await write(person, id, BETTER, unit);
      await settled(person, id, unit);
    }
    const sixth = await write(person, id, BETTER, 'a2');
    expect([sixth.status, sixth.error.code]).toEqual([429, 'QUOTA_EXCEEDED']);
    expect((await list(person, id)).left_today).toBe(0);
  });

  test('the same request twice is one try, and nothing else fits in while it is read', async () => {
    const person = await app.person();
    const id = await debate(person);
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    ai.answers.repair = async (body) => {
      await gate;
      return answers.repair(body);
    };
    const own = key();
    const first = await write(person, id, BETTER, 'a1', own);
    const again = await write(person, id, BETTER, 'a1', own);
    expect(again.data.repair.id).toBe(first.data.repair.id);
    expect((await write(person, id)).error.code).toBe('TURN_IN_PROGRESS');
    release();
    await settled(person, id);
    expect((await list(person, id)).arguments[0].attempts).toHaveLength(1);
  });

  test('what cannot be repaired is refused', async () => {
    const person = await app.person();
    const id = await debate(person);
    expect((await write(person, id, BETTER, 'a9')).status).toBe(404);
    expect((await write(person, id, 'Too short.')).error.code).toBe('TOO_SHORT_TO_EVALUATE');
    expect((await write(person, id, 'word '.repeat(200))).error.code).toBe('VALIDATION_ERROR');
    const draft = await steps.draft(person);
    expect((await person.get(`/debates/${draft.id}/repairs`)).status).toBe(404);
    expect((await list(person, id)).left_today).toBe(5);
  });

  test('spoken: transcribed once, judged, and the sound is gone and never listed', async () => {
    const person = await app.person();
    const id = await debate(person);
    ai.answers.transcribe = () => transcriptOf(BETTER);
    const repairId = await record(person, id);
    expect(await settled(person, id)).toMatchObject({ id: repairId, input_type: 'voice', text: BETTER, landed: true });
    const heard = ai.to('/transcribe').at(-1).body;
    assertContract('transcribe-request', heard);
    expect(heard).toMatchObject({ turn_id: repairId, max_seconds: 65 });
    await until(async () => (await table('recordings').findOne({ turn_id: repairId })).status === 'deleted');
    expect((await person.get(`/debates/${id}/recordings`)).data.recordings).toEqual([]);
    expect(await table('transcripts').countDocuments({ turn_id: repairId })).toBe(0);
  });

  test('silence costs no try', async () => {
    const person = await app.person();
    const id = await debate(person);
    ai.answers.transcribe = silence;
    await record(person, id);
    expect(await settled(person, id)).toMatchObject({ error_code: 'NO_SPEECH_DETECTED', retryable: false });
    expect((await list(person, id)).left_today).toBe(5);
    expect((await write(person, id)).data.repair.attempt).toBe(1);
    expect((await settled(person, id)).state).toBe('done');
    expect((await list(person, id)).arguments[0].attempts).toHaveLength(1);
  });

  test('a judge that fails can be asked again with the same words', async () => {
    const person = await app.person();
    const id = await debate(person);
    ai.answers.repair = () => ({ broken: true });
    await write(person, id);
    const failed = await settled(person, id);
    expect(failed).toMatchObject({ state: 'failed', retryable: true, text: BETTER, level_before: null });
    ai.answers.repair = answers.repair;
    const again = await person.post(`/debates/${id}/repairs/${failed.id}/retry`);
    expect(again.data).toMatchObject({ state: 'judging', error_code: null });
    expect((await settled(person, id)).landed).toBe(true);
    expect((await list(person, id)).left_today).toBe(4);
    expect((await person.post(`/debates/${id}/repairs/${failed.id}/retry`)).status).toBe(409);
  });

  test('somebody who needs help is not judged and loses no try', async () => {
    const person = await app.person();
    const id = await debate(person);
    const none = { level_before: null, level_after: null, comment: null };
    ai.answers.repair = (body) => ({ ...answers.repair(body), status: 'refused', reason: 'safety_stop', ...none });
    await write(person, id);
    expect(await settled(person, id)).toMatchObject({ state: 'failed', reason: 'safety_stop', error_code: null });
    expect((await list(person, id)).left_today).toBe(5);
  });

  test('a worker that died leaves nobody waiting', async () => {
    const person = await app.person();
    const id = await debate(person);
    await write(person, id);
    const { id: repairId } = await settled(person, id);
    const old = new Date(Date.now() - 3_600_000);
    await table('repairs').updateOne({ _id: repairId }, { $set: { state: 'judging', updated_at: old } });
    await app.worker.container.repairs.sweep();
    expect(await newest(person, id)).toMatchObject({ state: 'failed', retryable: true });
  });
});

describe('the other side (PRD 23.3) and what to work on (PRD 23.1)', () => {
  const evaluationOf = async (person, id) => {
    const { data } = await person.get(`/debates/${id}/evaluation`);
    assertContract('evaluation-view', data);
    return data;
  };
  const fair = async (person, id) => {
    let found;
    await until(async () => (found = (await evaluationOf(person, id)).fairness)?.status !== 'running', {
      timeout: 15_000,
    });
    return found;
  };
  const switched = async (person, id) => {
    const { data } = await person.post(`/debates/${id}/repeat`, { switch_side: true }, key());
    return data;
  };

  test('the report says how each earlier argument was treated, outside the score', async () => {
    const person = await app.person();
    const id = await debate(person);
    ai.answers.fairness = (body) => {
      const result = answers.fairness(body);
      const [point] = result.points;
      return { ...result, points: [{ ...point, treatment: 'fair', quote: quote(FIRST, 1) }] };
    };
    const other = await speak(person, await switched(person, id));
    expect(await fair(person, other)).toMatchObject({
      status: 'ready',
      debate_id: id,
      points: [{ text: FIRST, treatment: 'fair', quote: { text: FIRST } }],
    });
    const { body } = ai.to('/fairness').at(-1);
    assertContract('fairness-request', body);
    expect(body.position).toBe('against');
    expect(body.earlier.map(({ text }) => text)).toEqual([FIRST, SECOND, THIRD]);
    expect((await evaluationOf(person, other)).previous).toBeNull();
    expect((await evaluationOf(person, id)).fairness).toBeNull();
    const { achievements } = (await person.get('/achievements')).data;
    expect(achievements.find(({ code }) => code === 'both_sides').unlocked_at).not.toBeNull();
  });

  test('another topic, a failure or a deleted debate never breaks the report', async () => {
    const person = await app.person();
    const id = await debate(person);
    const draft = await switched(person, id);
    const same = { user_position: 'for' };
    const changed = (await person.patch(`/debates/${draft.id}`, { version: draft.version, ...same })).data;
    expect((await evaluationOf(person, await speak(person, changed))).fairness).toBeNull();

    const other = await speak(person, await switched(person, id));
    await fair(person, other);
    await table('debate_evaluations').updateOne({ debate_id: other }, { $set: { 'fairness.status': 'running' } });
    const { _id: evaluationId } = await table('debate_evaluations').findOne({ debate_id: other });
    await app.worker.container.fairness.fail(evaluationId);
    expect((await evaluationOf(person, other)).fairness.status).toBe('unavailable');

    await person.del(`/debates/${id}`);
    await table('debates').updateOne({ _id: id }, { $set: { deleted_at: new Date(Date.now() - 60_000) } });
    await app.worker.container.sweepDebates(`req_${'d'.repeat(32)}`);
    expect((await evaluationOf(person, other)).fairness).toBeNull();
    expect((await person.get(`/debates/${other}`)).data.switched_from).toBeNull();
  });

  test('own points only, the main and strongest first, and an older report still works', () => {
    const unit = (id, type, role, strength) => ({ id, type, role, strength, quote: quote(`text ${id}`, 1) });
    const units = [
      unit('a', 'claim', 'supporting', 5),
      unit('b', 'counterargument', 'main', 5),
      unit('c', 'position', 'main', 2),
      unit('d', 'reason', 'supporting', 3),
    ];
    expect(pointsOf({ argument_units: units, report }).map(({ id }) => id)).toEqual(['c', 'a', 'd']);
    expect(pointsOf({ report }).map(({ id }) => id)).toEqual(['a1', 'a2', 'a3']);
    expect(pointsOf({ report: null })).toEqual([]);
  });

  test('the setup of a second attempt knows the one thing to work on', async () => {
    const person = await app.person();
    const id = await debate(person);
    const { data: draft } = await person.post(`/debates/${id}/repeat`, { switch_side: false }, key());
    const { data } = await person.get(`/debates/${draft.id}/focus`);
    assertContract('debate-focus', data);
    expect(data.focus).toEqual({
      ...{ debate_id: id, criterion_name: 'Evidence and examples', instruction: 'Add one example.' },
    });
    expect((await person.get(`/debates/${id}/focus`)).data).toEqual({ focus: null });
  });
});
