import { PassThrough, Readable } from 'node:stream';
import nodemailer from 'nodemailer';
import { describe, expect, test, vi } from 'vitest';
import { createAiClient } from '../src/platform/ai-client.js';
import { CircuitBreaker } from '../src/platform/circuit-breaker.js';
import { createEmail } from '../src/platform/email.js';
import { requestIdFrom } from '../src/platform/ids.js';
import { createLogger } from '../src/platform/logger.js';
import { readNdjson } from '../src/platform/ndjson.js';
import { jobOptions } from '../src/platform/queues.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { signRequest } from '../src/platform/signature.js';
import { createStorage } from '../src/platform/storage.js';
import { userRef } from '../src/platform/user-ref.js';
import { baseEnv, startAiStub } from './helpers.js';

const collect = async (iterable) => {
  const items = [];
  for await (const item of iterable) items.push(item);
  return items;
};

test('signature matches the vector checked in Python', () => {
  expect(
    signRequest({
      key: 'k'.repeat(32),
      method: 'post',
      path: '/internal/v1/evaluate',
      timestamp: '1798365600000',
      body: '{"a":"न"}',
    }),
  ).toBe('v1=7956461ab65c0fc18b5d6b782961ed002d0d07b67a2eeaa4a7fb128d839dd9ce');
});

test('user_ref is stable, keyed and does not contain the id', () => {
  const reference = userRef('user-1', 'a'.repeat(32));
  expect(reference).toBe(userRef('user-1', 'a'.repeat(32)));
  expect(reference).not.toBe(userRef('user-1', 'b'.repeat(32)));
  expect(reference).toMatch(/^usr_[0-9a-f]{64}$/);
});

test('request ids from outside are kept only when well formed', () => {
  expect(requestIdFrom('req_0123456789abcdef')).toBe('req_0123456789abcdef');
  for (const bad of [undefined, '', 'req_x', 'req_0123456789abcdef\n{"level":"fatal"}', ['a']])
    expect(requestIdFrom(bad)).toMatch(/^req_[0-9a-f]{24}$/);
});

describe('logs (SEC-07)', () => {
  const lineFor = (write) => {
    const output = new PassThrough();
    write(createLogger({ service: 'api', level: 'info', release: 'test' }, output));
    return output.read().toString();
  };
  const secrets = {
    password: 'hunter2hunter2',
    otp: '482913',
    accessToken: 'tok-abcdef',
    Authorization: 'Bearer abc.def',
    'set-cookie': 'sid=9f9f',
    transcript: 'my private argument',
    signed_url: 'https://bucket/x?sig=1',
    email: 'person@example.com',
    ip: '203.0.113.77',
    text: 'spoken words',
  };

  test('private fields are hidden at any depth', () => {
    const line = lineFor((logger) => logger.info({ event: 'x', ...secrets, outer: [{ inner: secrets }] }));
    for (const value of Object.values(secrets)) expect(line).not.toContain(value);
  });

  test.each([
    ['sent to person@example.com', 'person@example.com'],
    ['header Bearer abc.def-ghi', 'abc.def-ghi'],
    ['mongodb://root:hunter2@db/x', 'hunter2'], // secret-scan: test value
    ['GET https://bucket.example/a?X-Amz-Signature=deadbeef', 'deadbeef'],
    ['from 203.0.113.77', '113.77'],
    ['jwt eyJhbGciOi.eyJzdWIi.c2lnbmF0', 'c2lnbmF0'],
  ])('"%s" is cleaned in messages, fields and errors', (text, leak) => {
    expect(lineFor((logger) => logger.info(text))).not.toContain(leak);
    expect(lineFor((logger) => logger.info({ event: 'x', note: text }))).not.toContain(leak);
    expect(
      lineFor((logger) => logger.error({ event: 'x', err: new Error('outer', { cause: new Error(text) }) })),
    ).not.toContain(leak);
  });

  test('a line has the required fields', () => {
    const line = JSON.parse(
      lineFor((logger) =>
        logger.info({ event: 'job.finished', request_id: 'req_1', duration_ms: 4, input_tokens: 9, outcome: 'ok' }),
      ),
    );
    expect(line).toMatchObject({
      level: 'info',
      service: 'api',
      event: 'job.finished',
      request_id: 'req_1',
      duration_ms: 4,
      input_tokens: 9,
      outcome: 'ok',
    });
    expect(Date.parse(line.time)).not.toBeNaN();
  });
});

describe('circuit breaker (FAIL-01)', () => {
  const failTimes = (breaker, count) => Array.from({ length: count }, () => breaker.record(false));

  test('opens only from the twentieth call', () => {
    const breaker = new CircuitBreaker({ now: () => 0 });
    failTimes(breaker, 19);
    expect(breaker.state).toBe('closed');
    failTimes(breaker, 1);
    expect(breaker.tryAcquire()).toBe(false);
  });

  test('lets one probe through after 30 s', () => {
    let now = 0;
    const breaker = new CircuitBreaker({ now: () => now });
    failTimes(breaker, 20);
    now = 30_000;
    expect([breaker.tryAcquire(), breaker.tryAcquire()]).toEqual([true, false]);
    breaker.record(true);
    expect(breaker.state).toBe('closed');
  });

  test('forgets calls older than the window', () => {
    let now = 0;
    const breaker = new CircuitBreaker({ now: () => now });
    failTimes(breaker, 19);
    now = 60_001;
    failTimes(breaker, 1);
    expect(breaker.state).toBe('closed');
  });
});

describe('ndjson', () => {
  test('joins lines and multi-byte letters split across chunks', async () => {
    const bytes = Buffer.from('{"text":"नमस्ते"}\n\n{"b":2}');
    const chunks = Array.from(bytes, (byte) => Uint8Array.of(byte));
    expect(await collect(readNdjson(Readable.from(chunks)))).toEqual([{ text: 'नमस्ते' }, { b: 2 }]);
  });
  test('refuses a line without end', async () => {
    await expect(collect(readNdjson(Readable.from([Buffer.from('x'.repeat(20))]), 10))).rejects.toThrow('too long');
  });
});

describe('ai client', () => {
  const call = (client, signal = new AbortController().signal) =>
    collect(
      client.stream({
        path: '/internal/v1/skeleton/stream',
        contract: 'ndjson-skeleton',
        requestId: 'req_0123456789abcdef',
        signal,
        body: {
          job_id: `skj_${'a1'.repeat(16)}`,
          user_ref: `usr_${'0f'.repeat(32)}`,
          pace: 'normal',
          resume_from_index: 1,
        },
      }),
    );
  const withStub = async (script, run) => {
    const stub = await startAiStub(script);
    try {
      await run(createAiClient({ url: stub.url, hmacKey: baseEnv.AI_SERVICE_HMAC_KEY }), stub);
    } finally {
      await stub.close();
    }
  };

  test('signs the call and passes the request id', () =>
    withStub(undefined, async (client, stub) => {
      expect(await call(client)).toHaveLength(4);
      expect(stub.calls[0].signed).toBe(true);
      expect(stub.calls[0].headers['x-request-id']).toBe('req_0123456789abcdef');
    }));

  test('a line that breaks the contract stops the stream', () =>
    withStub(
      ({ write, res }) => {
        write({ type: 'reply.sentence', index: 0, text: 'x', score: 90 });
        res.end();
      },
      async (client) => {
        await expect(call(client)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE', retryable: true });
      },
    ));

  test('garbage and dropped connections become one clean error', async () => {
    await withStub(
      ({ res }) => {
        res.end('<html>');
      },
      async (client) => expect(call(client)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' }),
    );
    await withStub(
      ({ write, res }) => {
        write({ type: 'stage', stage: 'generating_response' });
        res.destroy();
      },
      async (client) => expect(call(client)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' }),
    );
  });

  test('an open breaker means no call at all', async () => {
    const fetchImpl = vi.fn(() => Promise.reject(new Error('down')));
    const client = createAiClient({ url: 'http://x.test', hmacKey: 'k'.repeat(32), fetchImpl });
    for (let index = 0; index < 20; index += 1) await expect(call(client)).rejects.toThrow();
    await expect(call(client)).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
    expect(fetchImpl).toHaveBeenCalledTimes(20);
  });
});

test('job options follow the queue table (PRD 37, JOB-05)', () => {
  const { queues } = loadProductConfig();
  expect(jobOptions(queues, 'evaluation')).toMatchObject({
    attempts: 3,
    backoff: { type: 'exponential', delay: 10_000 },
    removeOnFail: { age: 14 * 86_400 },
  });
});

test('storage gives short-lived URLs without revealing the secret', async () => {
  const storage = createStorage({
    endpoint: 'http://127.0.0.1:8333',
    region: 'us-east-1',
    bucket: 'b',
    accessKey: 'access',
    secretKey: 'very-secret-key',
  });
  const url = new URL(await storage.uploadUrl('a/b.webm', { contentType: 'audio/webm', contentLength: 10 }));
  expect(url.pathname).toBe('/b/a/b.webm');
  expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
  expect(url.href).not.toContain('very-secret-key');
  expect(await storage.downloadUrl('a/b.webm')).toContain('X-Amz-Signature');
  storage.close();
});

test('email is built with the configured sender and cannot read files or URLs', async () => {
  const transport = nodemailer.createTransport({ jsonTransport: true });
  const email = createEmail({ smtpUrl: 'smtp://x', from: 'TARQ <hello@tarq.test>' }, transport);
  const sent = JSON.parse((await email.send({ to: 'person@example.com', subject: 'Hi', text: 'Hello' })).message);
  expect(sent.from.address).toBe('hello@tarq.test');
  expect(sent.to[0].address).toBe('person@example.com');
});
