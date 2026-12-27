import { describe, expect, test, vi } from 'vitest';
import { createApi } from '../src/lib/api.js';
import { readWebConfig } from '../src/lib/config.js';
import { clock, fill } from '../src/lib/format.js';
import { initialRun, reduceRun } from '../src/features/skeleton-check/useSkeletonRun.js';

const json = (status, value) => new Response(JSON.stringify(value), { status });

describe('api', () => {
  test('sends ids and returns the data', async () => {
    const fetchImpl = vi.fn(async () => json(202, { data: { ok: 1 }, meta: { request_id: 'req_server' } }));
    const api = createApi({ baseUrl: 'http://api.test/api/v1', fetchImpl });
    expect(await api.request('/x', { method: 'POST', body: { a: 1 }, idempotencyKey: 'k' })).toEqual({
      data: { ok: 1 },
      nextCursor: null,
      requestId: 'req_server',
      status: 202,
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('http://api.test/api/v1/x');
    expect(init.headers).toMatchObject({
      'idempotency-key': 'k',
      'content-type': 'application/json',
      'x-request-id': expect.stringMatching(/^req_[0-9a-f]{32}$/),
    });
  });
  test('turns the error envelope into an ApiError', async () => {
    const api = createApi({
      baseUrl: 'http://api.test',
      fetchImpl: async () =>
        json(422, {
          error: { code: 'IDEMPOTENCY_MISMATCH', message: 'No', retryable: false },
          meta: { request_id: 'req_a' },
        }),
    });
    await expect(api.request('/x')).rejects.toMatchObject({
      code: 'IDEMPOTENCY_MISMATCH',
      message: 'No',
      requestId: 'req_a',
      status: 422,
    });
  });
  test('explains a lost connection, a page that is not JSON and a slow server', async () => {
    const of = (fetchImpl, timeoutMs) => createApi({ baseUrl: 'http://api.test', fetchImpl, timeoutMs }).request('/x');
    await expect(of(async () => Promise.reject(new TypeError('failed')))).rejects.toMatchObject({
      code: 'NETWORK',
      retryable: true,
    });
    await expect(of(async () => new Response('<html>', { status: 502 }))).rejects.toMatchObject({
      code: 'BAD_RESPONSE',
      status: 502,
    });
    const hang = (_url, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    await expect(of(hang, 20)).rejects.toMatchObject({ code: 'TIMEOUT' });
  });
});

describe('web configuration', () => {
  test('lists every problem', () => {
    expect(() => readWebConfig({})).toThrow(/VITE_APP_ENV[\s\S]*VITE_API_BASE_URL/);
  });
  test('needs https outside local', () => {
    expect(() => readWebConfig({ VITE_APP_ENV: 'staging', VITE_API_BASE_URL: 'http://api.example.com' })).toThrow(
      /https/,
    );
    expect(
      readWebConfig({ VITE_APP_ENV: 'production', VITE_API_BASE_URL: 'https://api.example.com/api/v1/' }).apiBaseUrl,
    ).toBe('https://api.example.com/api/v1');
  });
});

test('formatting', () => {
  expect(fill('Needs {count} more, {other}', { count: 2 })).toBe('Needs 2 more, {other}');
  expect([0, 7, 61, 605].map(clock)).toEqual(['0:00', '0:07', '1:01', '10:05']);
});

describe('skeleton run', () => {
  const event = (name, data, id = '1-0') => ({ type: 'event', event: { id, event: name, data } });
  test('repeats and disorder do not corrupt the reply', () => {
    const run = [
      event('reply.delta', { index: 1, text: 'b' }),
      event('reply.delta', { index: 0, text: 'a' }),
      event('reply.delta', { index: 1, text: 'b' }),
    ].reduce(reduceRun, initialRun);
    expect(run.sentences.map(({ text }) => text)).toEqual(['a', 'b']);
  });
  test('a state replaces what was there, and a finished state ends the run', () => {
    const run = reduceRun(
      { ...initialRun, sentences: [{ index: 5, text: 'old' }] },
      event('state', { job: { status: 'completed', sentences: [{ index: 0, text: 'a' }] } }),
    );
    expect(run).toMatchObject({ done: true, sentences: [{ index: 0, text: 'a' }], error: null });
  });
  test('a failure keeps the sentences that arrived', () => {
    const run = [event('reply.delta', { index: 0, text: 'a' }), event('turn.failed', { code: 'PROVIDER_DOWN' })].reduce(
      reduceRun,
      initialRun,
    );
    expect(run).toMatchObject({ error: { code: 'PROVIDER_DOWN' }, sentences: [{ text: 'a' }], done: false });
  });
});
