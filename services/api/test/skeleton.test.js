import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { startApi } from '../src/api-runtime.js';
import { startWorker } from '../src/worker-runtime.js';
import { checkContract } from '../src/platform/contracts.js';
import { createContext, readEvents, sentences, startAiStub, until } from './helpers.js';

let ai;
let api;
let worker;
let script;
let base;
beforeAll(async () => {
  ai = await startAiStub((call) => script(call));
  const context = await createContext(2, { AI_SERVICE_URL: ai.url }, { requestsPerMinute: 10_000 });
  api = await startApi(context);
  worker = await startWorker(context);
  base = `http://127.0.0.1:${api.server.address().port}/api/v1/skeleton/jobs`;
});
afterAll(async () => {
  await api?.stop();
  await worker?.stop();
  await ai?.close();
});

const sendAll = ({ body, write, res }) => {
  write({ type: 'stage', stage: 'generating_response' });
  for (let index = body.resume_from_index; index < 3; index += 1)
    write({ type: 'reply.sentence', index, text: sentences[index] });
  write({ type: 'done' });
  res.end();
};
beforeEach(() => {
  script = sendAll;
  ai.calls.length = 0;
});

const create = async () => {
  const response = await fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: '{}',
  });
  const payload = await response.json();
  expect(payload.error).toBeUndefined();
  return payload.data;
};
const read = async (id) => (await (await fetch(`${base}/${id}`)).json()).data;
/** The result is saved first and announced after, so "finished" means both. */
const finished = (id) =>
  until(async () => {
    const job = await read(id);
    const events = await api.container.events.after(id, '0-0');
    return ['done', 'turn.failed'].includes(events.at(-1)?.event) && job;
  });
const deltas = (events) => events.filter(({ event }) => event === 'reply.delta').map(({ data }) => data.index);

describe('live events', () => {
  test('a run arrives as state, stage, three sentences, done, with growing ids', async () => {
    // Held back until the reader is connected, so it sees every event from the start.
    const { turn } = worker.container.queues;
    await turn.pause();
    const { job_id: id } = await create();
    const reading = readEvents(`${base}/${id}/events`, {
      stop: (events) => {
        if (events.length === 1) void turn.resume();
        return events.at(-1).event === 'done';
      },
    });
    const { events, response } = await reading;
    expect(events.map(({ event }) => event)).toEqual([
      'state',
      'turn.stage',
      'reply.delta',
      'reply.delta',
      'reply.delta',
      'done',
    ]);
    for (const { id, event, data } of events)
      expect(checkContract('sse-event', { id, event, data })).toEqual({ valid: true, issues: [] });
    const order = events.slice(1).map(({ id: eventId }) => eventId.split('-').map(Number));
    expect(
      order.every(
        (next, index) =>
          index === 0 ||
          next[0] > order[index - 1][0] ||
          (next[0] === order[index - 1][0] && next[1] > order[index - 1][1]),
      ),
    ).toBe(true);
    expect(Object.fromEntries(response.headers)).toMatchObject({
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    });
    expect(ai.calls[0].signed).toBe(true);
  });

  test('Last-Event-ID replays exactly what was missed, from every position', async () => {
    const { job_id: id } = await create();
    await finished(id);
    const all = await api.container.events.after(id, '0-0');
    expect(all).toHaveLength(5);
    for (const [index, event] of all.entries()) {
      const { events } = await readEvents(`${base}/${id}/events`, { lastEventId: event.id });
      expect(events.map(({ id: eventId }) => eventId)).toEqual(all.slice(index + 1).map(({ id: eventId }) => eventId));
    }
  });

  test.each(['1-0', 'garbage', '99999999999999-0'])(
    'an id that is not in the stream (%s) gets a fresh state',
    async (lastEventId) => {
      const { job_id: id } = await create();
      await finished(id);
      const { events } = await readEvents(`${base}/${id}/events`, { lastEventId });
      expect(events.map(({ event }) => event)).toEqual(['state']);
      expect(events[0].data.job.sentences).toHaveLength(3);
    },
  );

  test('state still works after the stream has expired', async () => {
    const { job_id: id } = await create();
    await finished(id);
    await api.container.redis.del(api.container.events.keyOf(id));
    const { events } = await readEvents(`${base}/${id}/events`);
    expect(events[0].data.job.status).toBe('completed');
  });

  test('closed clients leave nothing behind', async () => {
    await until(() => api.sse.connections === 0);
  });

  test('the stream key expires on its own (EVENT-01)', async () => {
    const { job_id: id } = await create();
    await finished(id);
    const ttl = await api.container.redis.ttl(api.container.events.keyOf(id));
    expect(ttl).toBeGreaterThan(3500);
    expect(ttl).toBeLessThanOrEqual(3600);
  });
});

describe('no loss and no duplicates (JOB-03)', () => {
  test('a connection that drops after sentence one resumes at sentence two', async () => {
    script = (call) => {
      if (call.attempt > 1) return sendAll(call);
      call.write({ type: 'reply.sentence', index: 0, text: sentences[0] });
      setTimeout(() => call.res.destroy(), 50);
      return undefined;
    };
    const { job_id: id } = await create();
    const job = await finished(id);
    expect(job.status).toBe('completed');
    expect(job.sentences.map(({ text }) => text)).toEqual(sentences);
    expect(ai.calls.map(({ body }) => body.resume_from_index)).toEqual([0, 1]);
    expect(deltas(await api.container.events.after(id, '0-0'))).toEqual([0, 1, 2]);
  });

  test('a crash between saving and publishing is repaired on the next run', async () => {
    const { skeleton, db, events } = worker.container;
    const { job_id: id } = await create();
    await finished(id);
    // Rebuild the state a crash leaves: two sentences saved, only the first announced.
    await api.container.redis.del(events.keyOf(id), `${events.keyOf(id)}:published`);
    await db
      .collection('skeleton_jobs')
      .updateOne({ _id: id }, { $set: { status: 'running' }, $pop: { sentences: 1 } });
    await events.publishOnce(id, 'sentence:0', 'reply.delta', { turn_id: id, index: 0, text: sentences[0] });
    await skeleton.run({ id, requestId: 'req_0123456789abcdef', signal: new AbortController().signal });
    expect(deltas(await events.after(id, '0-0'))).toEqual([0, 1, 2]);
    expect(ai.calls.at(-1).body.resume_from_index).toBe(2);
  });

  test('two workers on the same job store and announce each sentence once', async () => {
    const { skeleton, events } = worker.container;
    const { job_id: id } = await create();
    const signal = new AbortController().signal;
    await Promise.allSettled(
      Array.from({ length: 4 }, () => skeleton.run({ id, requestId: 'req_0123456789abcdef', signal })),
    );
    const job = await finished(id);
    expect(job.sentences.map(({ index }) => index)).toEqual([0, 1, 2]);
    expect(deltas(await events.after(id, '0-0'))).toEqual([0, 1, 2]);
  });

  test('running a finished job again calls nobody', async () => {
    const { job_id: id } = await create();
    await finished(id);
    ai.calls.length = 0;
    await worker.container.skeleton.run({
      id,
      requestId: 'req_0123456789abcdef',
      signal: new AbortController().signal,
    });
    expect(ai.calls).toHaveLength(0);
  });
});

describe('failure', () => {
  test('after the last attempt the person is told, and what arrived is kept', async () => {
    script = ({ body, write, res }) => {
      if (body.resume_from_index === 0) write({ type: 'reply.sentence', index: 0, text: sentences[0] });
      write({ type: 'error', code: 'LLM_FAILED', retryable: true });
      res.end();
    };
    const { job_id: id } = await create();
    const { events } = await readEvents(`${base}/${id}/events`);
    expect(events.at(-1)).toMatchObject({ event: 'turn.failed', data: { code: 'LLM_FAILED', retryable: true } });
    expect(await read(id)).toMatchObject({ status: 'failed', error_code: 'LLM_FAILED', sentences: [{ index: 0 }] });
    expect(ai.calls).toHaveLength(2);
    const failed = await worker.container.queues.turn.getJob(`skeleton.${id}`);
    expect(await failed.getState()).toBe('failed');
  });

  test('the sweeper closes work that nobody is doing (TURN-06)', async () => {
    const { skeleton, db } = worker.container;
    const id = `skj_${'9'.repeat(32)}`;
    const old = new Date(Date.now() - 10 * 60 * 1000);
    await db.collection('skeleton_jobs').insertOne({
      _id: id,
      status: 'running',
      pace: 'normal',
      sentences: [],
      error_code: null,
      attempts: 1,
      expires_at: new Date(Date.now() + 60_000),
      created_at: old,
      updated_at: old,
    });
    await until(async () => (await skeleton.sweep(), (await read(id)).status === 'failed'));
    const { events } = await readEvents(`${base}/${id}/events`);
    expect(events.at(-1).data.job.error_code).toBe('SERVICE_UNAVAILABLE');
  });
});

test('the outbox delivers a row that was committed but never sent (JOB-06)', async () => {
  const { db, queues } = worker.container;
  const id = `skj_${'7'.repeat(32)}`;
  const now = new Date();
  await db.collection('skeleton_jobs').insertOne({
    _id: id,
    status: 'queued',
    pace: 'normal',
    sentences: [],
    error_code: null,
    attempts: 0,
    expires_at: new Date(Date.now() + 60_000),
    created_at: now,
    updated_at: now,
  });
  await db.collection('outbox').insertOne({
    queue: 'turn',
    name: 'skeleton',
    job_id: `skeleton.${id}`,
    payload: { request_id: 'req_0123456789abcdef', resource_id: id },
    claimed_until: new Date(0),
    sent_at: null,
    created_at: now,
    updated_at: now,
  });
  expect((await finished(id)).status).toBe('completed');
  const job = await queues.turn.getJob(`skeleton.${id}`);
  expect(checkContract('job-payload', job.data)).toEqual({ valid: true, issues: [] });
});
