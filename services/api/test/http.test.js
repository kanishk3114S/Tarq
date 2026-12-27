import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startApi } from '../src/api-runtime.js';
import { createApp } from '../src/app.js';
import { createTokens } from '../src/modules/auth/tokens.js';
import { checkContract } from '../src/platform/contracts.js';
import { createContext, silent } from './helpers.js';

const ORIGIN = 'http://localhost:5173';
let api;
let context;
beforeAll(async () => {
  context = await createContext(1);
  api = await startApi(context);
});
afterAll(() => api?.stop());

const start = (body = {}, key = randomUUID()) =>
  request(api.server).post('/api/v1/skeleton/jobs').set('Idempotency-Key', key).send(body);
const expectError = (response, status, code) => {
  expect(response.status).toBe(status);
  expect(response.body.error.code).toBe(code);
  expect(checkContract('error-envelope', response.body)).toEqual({ valid: true, issues: [] });
};
const appWith = ({ skeletonStub, ...changes }) =>
  createApp({
    ...context,
    checks: {},
    cache: api.container.redis,
    services: { ...api.container, ...(skeletonStub ? { skeleton: skeletonStub } : {}) },
    sse: {},
    ...changes,
  });

describe('envelopes and headers', () => {
  test('liveness and readiness say ok and nothing else', async () => {
    for (const path of ['live', 'ready']) {
      const response = await request(api.server).get(`/api/v1/health/${path}`);
      expect(response.status).toBe(200);
      expect(checkContract('success-envelope', response.body).valid).toBe(true);
      expect(checkContract('health', response.body.data).valid).toBe(true);
    }
  });

  test('a failed dependency gives 503 without naming it', async () => {
    const app = appWith({ checks: { mongodb: () => Promise.reject(new Error('10.0.0.5 refused')) } });
    const response = await request(app).get('/api/v1/health/ready');
    expectError(response, 503, 'SERVICE_UNAVAILABLE');
    expect(response.text).not.toMatch(/mongo|10\.0/i);
  });

  test('security headers are set (SEC-01)', async () => {
    const { headers } = await request(api.server).get('/api/v1/health/live');
    expect(headers['content-security-policy']).toBe(
      "default-src 'none';frame-ancestors 'none';base-uri 'none';form-action 'none'",
    );
    expect(headers['strict-transport-security']).toContain('max-age=31536000');
    expect(headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    });
    expect(headers['permissions-policy']).toContain('microphone=()');
    expect(headers).not.toHaveProperty('x-powered-by');
  });

  test('request ids are echoed when valid and replaced when not', async () => {
    const id = 'req_0123456789abcdef';
    const good = await request(api.server).get('/api/v1/health/live').set('X-Request-Id', id);
    expect([good.headers['x-request-id'], good.body.meta.request_id]).toEqual([id, id]);
    const bad = await request(api.server).get('/api/v1/health/live').set('X-Request-Id', 'nope nope');
    expect(bad.body.meta.request_id).toMatch(/^req_[0-9a-f]{24}$/);
  });

  test('unknown paths and malformed URLs are 404', async () => {
    expectError(await request(api.server).get('/api/v1/nope'), 404, 'NOT_FOUND');
    expectError(await request(api.server).get('/api/v1/skeleton/jobs/%E0%A4%A'), 404, 'NOT_FOUND');
  });

  test('an unexpected crash shows nothing internal', async () => {
    const app = appWith({
      skeletonStub: {
        get: () => {
          throw new Error('secret table name');
        },
      },
    });
    const response = await request(app).get('/api/v1/skeleton/jobs/x');
    expectError(response, 500, 'INTERNAL_ERROR');
    expect(response.text).not.toContain('secret table');
  });
});

describe('CORS (SEC-02)', () => {
  test('only the exact configured origin is allowed', async () => {
    const allowed = await request(api.server).get('/api/v1/health/live').set('Origin', ORIGIN);
    expect(allowed.headers['access-control-allow-origin']).toBe(ORIGIN);
    for (const origin of ['http://localhost:5174', 'http://localhost:5173.evil.test', 'null']) {
      const refused = await request(api.server).get('/api/v1/health/live').set('Origin', origin);
      expect(refused.headers).not.toHaveProperty('access-control-allow-origin');
      expectError(await start().set('Origin', origin), 403, 'ORIGIN_NOT_ALLOWED');
    }
  });

  test('preflight lists the headers the client sends', async () => {
    const response = await request(api.server).options('/api/v1/skeleton/jobs').set('Origin', ORIGIN);
    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-headers']).toMatch(/Idempotency-Key.*Last-Event-ID/);
  });
});

describe('input (SEC-04)', () => {
  test('objects in place of strings and unknown fields are refused', async () => {
    const injected = await start({ pace: { $ne: null } });
    expectError(injected, 400, 'VALIDATION_ERROR');
    expect(injected.body.error.details[0].field).toBe('pace');
    expectError(await start({ pace: 'slow', role: 'admin' }), 400, 'VALIDATION_ERROR');
  });

  test('broken, missing and oversized bodies are refused', async () => {
    const post = () => request(api.server).post('/api/v1/skeleton/jobs').set('Idempotency-Key', randomUUID());
    expectError(await post().type('json').send('{"pace":'), 400, 'BAD_REQUEST');
    expectError(await post(), 400, 'VALIDATION_ERROR');
    expectError(await start({ pace: 'x'.repeat(101 * 1024) }), 413, 'FILE_TOO_LARGE');
  });
});

describe('idempotency (TURN-02)', () => {
  test('the key is required and must be a UUID', async () => {
    expectError(await request(api.server).post('/api/v1/skeleton/jobs').send({}), 400, 'VALIDATION_ERROR');
    expectError(await start({}, 'abc'), 400, 'VALIDATION_ERROR');
  });

  test('the same key returns the same job, also when the default is spelled out', async () => {
    const key = randomUUID();
    const first = await start({}, key);
    const second = await start({ pace: 'normal' }, key.toUpperCase());
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(second.body.data.job_id).toBe(first.body.data.job_id);
  });

  test('the same key with another body is 422', async () => {
    const key = randomUUID();
    await start({ pace: 'normal' }, key);
    expectError(await start({ pace: 'slow' }, key), 422, 'IDEMPOTENCY_MISMATCH');
  });

  test('twelve simultaneous copies create one job and one outbox row', async () => {
    const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 12 }, () => start({}, key)));
    const ids = new Set(responses.map((response) => response.body.data?.job_id));
    expect(responses.filter(({ status }) => status === 201)).toHaveLength(1);
    expect(ids.size).toBe(1);
    const [id] = ids;
    expect(await api.container.db.collection('outbox').countDocuments({ 'payload.resource_id': id })).toBe(1);
  });
});

test('jobs are read by exact id only, and show no internal field', async () => {
  const { body } = await start();
  const response = await request(api.server).get(`/api/v1/skeleton/jobs/${body.data.job_id}`);
  expect(checkContract('skeleton-job', response.body.data)).toEqual({ valid: true, issues: [] });
  for (const id of [`skj_${'0'.repeat(32)}`, 'x', '$ne']) {
    expectError(await request(api.server).get(`/api/v1/skeleton/jobs/${id}`), 404, 'NOT_FOUND');
    expectError(await request(api.server).get(`/api/v1/skeleton/jobs/${id}/events`), 404, 'NOT_FOUND');
  }
});

test('the skeleton does not exist in production', async () => {
  const app = appWith({ config: { ...context.config, appEnv: 'production', isProduction: true } });
  expectError(await request(app).post('/api/v1/skeleton/jobs').send({}), 404, 'NOT_FOUND');
});

test('the rate limit answers 429 with headers, and health is exempt', async () => {
  const product = {
    ...context.product,
    limits: { ...context.product.limits, api: { ...context.product.limits.api, requests_per_minute: 3 } },
  };
  await api.container.redis.del(...(await api.container.redis.keys('rate:*')).concat('none'));
  const app = appWith({ product, logger: silent });
  const statuses = [];
  let last;
  for (let index = 0; index < 4; index += 1) {
    last = await request(app).get('/api/v1/nope');
    statuses.push(last.status);
  }
  expect(statuses).toEqual([404, 404, 404, 429]);
  expectError(last, 429, 'RATE_LIMITED');
  expect(last.headers).toHaveProperty('ratelimit');
  expect(last.headers).toHaveProperty('retry-after');
  expect((await request(app).get('/api/v1/health/live')).status).toBe(200);
});

test('people who share an address each have their own request limit (PRD 41.1)', async () => {
  const product = {
    ...context.product,
    limits: { ...context.product.limits, api: { ...context.product.limits.api, requests_per_minute: 2 } },
  };
  await api.container.redis.del(...(await api.container.redis.keys('rate:*')).concat('none'));
  const app = appWith({ product, logger: silent });
  const tokens = createTokens({ secret: context.config.accessSecret, issuer: context.config.apiOrigin, minutes: 1 });
  const ask = async (token) => (await request(app).get('/api/v1/nope').set('Authorization', `Bearer ${token}`)).status;
  const [asha, ravi] = await Promise.all(
    ['a', 'b'].map((letter) =>
      tokens.signAccess({ userId: letter.repeat(24), sessionId: 'c'.repeat(24), role: 'user' }),
    ),
  );
  expect([await ask(asha), await ask(asha), await ask(asha)]).toEqual([404, 404, 429]);
  expect(await ask(ravi)).toBe(404);
  // An invented token does not give anyone a fresh count.
  expect([await ask('x.y.z'), await ask('p.q.r'), await ask('k.l.m')]).toEqual([404, 404, 429]);
});
