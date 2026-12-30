import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { expect, inject, test } from 'vitest';
import { startApi } from '../src/api-runtime.js';
import { startWorker } from '../src/worker-runtime.js';
import { connectDatabase } from '../src/platform/db.js';
import { assertNoEviction } from '../src/platform/redis.js';
import { createContext, readEvents, sentences, startAiStub, until } from './helpers.js';

test('a stopping worker finishes the job it holds (PRD 54.3)', async () => {
  const ai = await startAiStub(async ({ write, res }) => {
    for (const [index, text] of sentences.entries()) {
      write({ type: 'reply.sentence', index, text });
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    write({ type: 'done' });
    res.end();
  });
  const context = await createContext(3, { AI_SERVICE_URL: ai.url });
  const api = await startApi(context);
  const worker = await startWorker(context);
  const base = `http://127.0.0.1:${api.server.address().port}/api/v1/skeleton/jobs`;
  const created = await fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: '{}',
  });
  const id = (await created.json()).data.job_id;
  const read = async () => (await (await fetch(`${base}/${id}`)).json()).data;
  await until(async () => (await read()).sentences.length >= 1);
  await worker.stop();
  expect(await read()).toMatchObject({ status: 'completed', sentences: [{ index: 0 }, { index: 1 }, { index: 2 }] });
  await api.stop();
  await ai.close();
});

test('a stopping api ends live streams so clients reconnect', async () => {
  const context = await createContext(3);
  const api = await startApi(context);
  const base = `http://127.0.0.1:${api.server.address().port}/api/v1/skeleton/jobs`;
  const created = await fetch(base, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: '{}',
  });
  const id = (await created.json()).data.job_id;
  // A connection counts before its first event is on the way, so wait for the event itself.
  let seen = 0;
  const reading = readEvents(`${base}/${id}/events`, {
    stop: (events) => {
      seen = events.length;
      return false;
    },
  });
  await until(() => seen === 1);
  expect(api.sse.connections).toBe(1);
  await api.stop();
  expect((await reading).events.map(({ event }) => event)).toEqual(['state']);
});

test('queues refuse a Redis that evicts keys (JOB-07)', async () => {
  const redis = { info: async () => 'maxmemory_policy:allkeys-lru\r\n' };
  await expect(assertNoEviction(redis)).rejects.toThrow('noeviction');
  const real = new Redis(inject('stores').redisUrl);
  await expect(assertNoEviction(real)).resolves.toBeUndefined();
  await real.quit();
});

test('indexes that protect the data exist', async () => {
  const context = await createContext(3);
  const api = await startApi(context);
  const db = await connectDatabase(context.config.mongodbUri);
  const names = async (collection) => (await db.collection(collection).indexes()).map(({ name }) => name);
  expect(await names('outbox')).toEqual(expect.arrayContaining(['pending', 'sent_ttl']));
  expect(await names('idempotency_keys')).toContain('expiry');
  expect(await names('skeleton_jobs')).toEqual(expect.arrayContaining(['expiry', 'sweep']));
  await db.close();
  await api.stop();
});
