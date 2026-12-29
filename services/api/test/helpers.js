import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { Redis } from 'ioredis';
import { inject } from 'vitest';
import { loadConfig } from '../src/platform/config.js';
import { createLogger } from '../src/platform/logger.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { signRequest } from '../src/platform/signature.js';

const secret = (name) => `${name}-test-value-0123456789abcdef0123456789`;

export const baseEnv = Object.freeze({
  NODE_ENV: 'test',
  APP_ENV: 'ci',
  PORT: '4000',
  WEB_ORIGIN: 'http://localhost:5173',
  API_ORIGIN: 'http://localhost:4000',
  LOG_LEVEL: 'silent',
  RELEASE: 'test',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/tarq',
  REDIS_URL: 'redis://127.0.0.1:6379',
  REDIS_CACHE_URL: 'redis://127.0.0.1:6379',
  JWT_ACCESS_SECRET: secret('jwt'),
  OTP_PEPPER: secret('otp'),
  USER_REF_SECRET: secret('ref'),
  MEDIA_TOKEN_SECRET: secret('media'),
  JOB_PAYLOAD_KEY: secret('job'),
  AI_SERVICE_URL: 'http://127.0.0.1:8000',
  AI_SERVICE_HMAC_KEY: secret('hmac'),
  EMAIL_PROVIDER: 'smtp',
  EMAIL_SMTP_URL: 'smtp://127.0.0.1:1025',
  EMAIL_FROM: 'TARQ <hello@tarq.test>',
  OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:8333',
  OBJECT_STORAGE_REGION: 'us-east-1',
  OBJECT_STORAGE_BUCKET: 'tarq-local',
  OBJECT_STORAGE_ACCESS_KEY: 'local-access',
  OBJECT_STORAGE_SECRET_KEY: 'local-secret',
});

export const silent = createLogger({ service: 'test', level: process.env.TEST_LOG ?? 'silent' });

/** Tests that watch a job by asking again and again need more room than one person does. */
const withLimit = (product, perMinute) =>
  perMinute
    ? { ...product, limits: { ...product.limits, api: { ...product.limits.api, requests_per_minute: perMinute } } }
    : product;

/** A context with its own database and its own Redis database, so test files can run side by side. */
export async function createContext(redisIndex, env = {}, { requestsPerMinute } = {}) {
  const { mongodbUri, redisUrl } = inject('stores');
  const uri = new URL(mongodbUri);
  uri.pathname = `/test_${randomBytes(6).toString('hex')}`;
  const redis = new Redis(`${redisUrl}/${redisIndex}`);
  await redis.flushdb();
  await redis.quit();
  const url = `${redisUrl}/${redisIndex}`;
  const processEnv = { ...baseEnv, MONGODB_URI: uri.href, REDIS_URL: url, REDIS_CACHE_URL: url, ...env };
  return {
    /** The same settings for a child process. */
    processEnv,
    config: {
      ...loadConfig(processEnv),
      port: 0,
    },
    product: withLimit(loadProductConfig(), requestsPerMinute),
    logger: silent,
  };
}

export const sentences = ['One.', 'Two.', 'Three.'];

/**
 * A stand-in for Python that checks signatures and streams NDJSON. `script` decides what each call sends.
 * @param {(call: {body: any, attempt: number, write: (line: object) => void, res: import('node:http').ServerResponse}) => Promise<void> | void} [script]
 */
export async function startAiStub(script) {
  const calls = [];
  const defaultScript = ({ body, write, res }) => {
    write({ type: 'stage', stage: 'generating_response' });
    for (let index = body.resume_from_index; index < 3; index += 1)
      write({ type: 'reply.sentence', index, text: sentences[index] });
    write({ type: 'done' });
    res.end();
  };
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const text = Buffer.concat(chunks);
    const expected = signRequest({
      key: baseEnv.AI_SERVICE_HMAC_KEY,
      method: req.method,
      path: req.url,
      timestamp: req.headers['x-tarq-timestamp'],
      body: text,
    });
    const body = JSON.parse(text.toString() || '{}');
    calls.push({
      path: req.url,
      method: req.method,
      body,
      headers: req.headers,
      signed: expected === req.headers['x-tarq-signature'],
    });
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    await (script ?? defaultScript)({
      path: req.url,
      body,
      res,
      attempt: calls.length,
      write: (line) => res.write(`${JSON.stringify(line)}\n`),
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

export async function until(check, { timeout = 10_000, every = 25 } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error('Condition was not met in time');
    await new Promise((resolve) => setTimeout(resolve, every));
  }
}

/** Read server-sent events until `stop` says so or the server ends the stream. */
export async function readEvents(url, { lastEventId, stop = () => false, headers = {} } = {}) {
  const controller = new AbortController();
  const response = await fetch(url, {
    headers: { ...headers, ...(lastEventId ? { 'last-event-id': lastEventId } : {}) },
    signal: controller.signal,
  });
  const events = [];
  let buffer = '';
  if (!response.ok) return { response, events, json: await response.json() };
  try {
    for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
      buffer += chunk;
      let end;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const fields = Object.fromEntries(
          buffer
            .slice(0, end)
            .split('\n')
            .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]),
        );
        buffer = buffer.slice(end + 2);
        events.push({ id: fields.id ?? null, event: fields.event, data: JSON.parse(fields.data), at: Date.now() });
        if (stop(events)) {
          controller.abort();
          return { response, events };
        }
      }
    }
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  }
  return { response, events };
}
