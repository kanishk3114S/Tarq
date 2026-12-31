import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { describe, expect, test, vi } from 'vitest';
import { createAiClient } from '../src/platform/ai-client.js';
import { filterNodeEnv } from '../src/platform/filter-env.js';
import { signRequest } from '../src/platform/signature.js';
import { healthRoutes } from '../src/modules/health/routes.js';
import { securityHeaders } from '../../../infra/web-server/server.mjs';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));

// The fields Vercel accepts for a daemon, from https://openapi.vercel.sh/vercel.json on 30 December 2026.
// It refuses the whole deployment for any other name.
const DAEMON_FIELDS = [
  'root',
  'entrypoint',
  'image',
  'architecture',
  'command',
  'instances',
  'resources',
  'terminationGracePeriodSeconds',
  'livenessProbe',
  'bindings',
];

describe('vercel.json (ADR-0032)', () => {
  const config = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));

  test('declares web, api, private ai, worker daemon, and safe routing', () => {
    expect(config.$schema).toBe('https://openapi.vercel.sh/vercel.json');
    expect(config.regions).toEqual(['bom1']);
    // Only main deploys. No branch does, and there are no previews.
    expect(config.git?.deploymentEnabled).toEqual({ '**': false, main: true });
    expect(Object.keys(config.services).sort()).toEqual(['ai', 'api', 'web']);
    expect(config.daemons.worker.terminationGracePeriodSeconds).toBe(70);
    expect(config.daemons.worker.resources).toEqual({ requests: { memory: '1Gi' } });
    for (const field of Object.keys(config.daemons.worker)) expect(DAEMON_FIELDS).toContain(field);
    // Vercel also refuses a name like api.Dockerfile, which its schema does not say.
    for (const { root, entrypoint } of [...Object.values(config.services), config.daemons.worker]) {
      expect(entrypoint).toMatch(/(^|\/)Dockerfile(\.\w+)?$/);
      expect(existsSync(resolve(ROOT, root, entrypoint))).toBe(true);
    }
    expect(config.daemons.worker.instances.bom1).toBe(1);
    expect(config.daemons.worker.command).toEqual(['node', 'src/worker.js']);

    // Who calls a private service must trust the host's authority, which Node reads from the system certificate file.
    // Without the file every call fails with SELF_SIGNED_CERT_IN_CHAIN, and no debate works.
    for (const caller of [config.services.api, config.daemons.worker]) {
      const image = readFileSync(resolve(ROOT, caller.root, caller.entrypoint), 'utf8');
      expect(image.slice(image.lastIndexOf('\nFROM '))).toMatch(/apt-get install .*\bca-certificates\b/);
    }

    // The website's file for Vercel is the normal one with its public values filled in, and nothing else.
    const steps = (name) =>
      readFileSync(resolve(ROOT, 'infra/docker', name), 'utf8')
        .split(/\r?\n/)
        .filter((line) => !line.startsWith('#'))
        .map((line) => line.replace(/^(ARG \w+)=.*$/, '$1'));
    expect(steps('Dockerfile.webvercel')).toEqual(steps('Dockerfile.web'));
    // Everybody can open this website, so it is built without the pages below /dev.
    expect(readFileSync(resolve(ROOT, 'infra/docker/Dockerfile.webvercel'), 'utf8')).toMatch(
      /^ARG VITE_APP_ENV=production$/m,
    );

    // Rewrites: /api/v1/* -> api BEFORE /* -> web; NEVER to ai.
    expect(config.rewrites).toEqual([
      { source: '/api/v1/(.*)', destination: { service: 'api' } },
      { source: '/(.*)', destination: { service: 'web' } },
    ]);
    for (const rule of config.rewrites) expect(rule.destination.service).not.toBe('ai');

    // Private bindings to ai for both api and worker.
    for (const caller of [config.services.api, config.daemons.worker]) {
      expect(caller.bindings).toContainEqual({
        type: 'service',
        service: 'ai',
        format: 'url',
        env: 'AI_SERVICE_URL',
      });
    }
    const raw = JSON.stringify(config);
    expect(raw).not.toMatch(/SECRET|API_KEY|MONGODB_URI|REDIS_URL|sk_|gsk_/i);
  });

  test('web Dockerfile serves server.mjs with all required security headers', () => {
    const headers = securityHeaders({
      apiOrigin: 'https://tarq.vercel.app',
      storageOrigin: 'https://bucket.s3.ap-south-1.amazonaws.com',
      secure: true,
    });
    expect(headers['Content-Security-Policy']).toContain("default-src 'none'");
    expect(headers['Content-Security-Policy']).toContain("script-src 'self'");
    expect(headers['Content-Security-Policy']).toContain('https://bucket.s3.ap-south-1.amazonaws.com');
    expect(headers['Content-Security-Policy']).toContain('upgrade-insecure-requests');
    expect(headers['Strict-Transport-Security']).toContain('max-age=31536000');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
  });
});

describe('ai-client binding URL paths and secret filtering (SEC-06)', () => {
  test('signs the full path including any binding path prefix and refuses query strings', async () => {
    const key = randomBytes(24).toString('hex');
    const seen = [];
    const fetchImpl = vi.fn(async (url, init) => {
      seen.push({ url, headers: init.headers, body: init.body });
      return new Response('{"status":"ok"}\n', { status: 200, headers: { 'content-type': 'application/x-ndjson' } });
    });
    const client = createAiClient({
      url: 'https://internal.example/svc/ai/',
      hmacKey: key,
      fetchImpl,
      now: () => 1_700_000_000_000,
    });
    const reply = await client
      .ask({
        path: '/internal/v1/topics/check',
        body: { title: 'Test' },
        contract: 'topic-check-response',
        requestId: 'req_test1234567890123456',
        signal: AbortSignal.timeout(1000),
      })
      .catch(() => null);
    expect(reply).toBeNull(); // contract schema intentionally doesn't match stub line
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe('https://internal.example/svc/ai/internal/v1/topics/check');
    expect(seen[0].headers['x-tarq-signature']).toBe(
      signRequest({
        key,
        method: 'POST',
        path: '/svc/ai/internal/v1/topics/check',
        timestamp: '1700000000000',
        body: seen[0].body,
      }),
    );

    const bad = createAiClient({ url: 'https://internal.example/ai?token=x', hmacKey: key, fetchImpl });
    await expect(
      bad.ask({
        path: '/internal/v1/topics/check',
        contract: 'topic-check-response',
        requestId: 'req_test1234567890123456',
        signal: AbortSignal.timeout(1000),
      }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });
  });

  test('filterNodeEnv strips AI-only secrets and keeps Node/Vercel/system vars', () => {
    const env = {
      PATH: '/usr/bin',
      NODE_ENV: 'production',
      VERCEL_ENV: 'production',
      PORT: '8080',
      MONGODB_URI: 'mongodb+srv://x',
      JWT_ACCESS_SECRET: 's1',
      LLM_PRIMARY_API_KEY: 'groq',
      STT_PRIMARY_API_KEY: 'stt',
      TTS_PRIMARY_API_KEY: 'tts',
      LANGSMITH_TRACING: 'true',
      CHECKPOINT_MONGODB_URI: 'mongodb+srv://ckpt',
      HMAC_KEY: 'ai-only-alias',
      PROVIDER_CONFIG_PATH: 'config/providers.groq.json',
      ALLOW_LIVE_PROVIDERS: 'true',
    };
    const removed = filterNodeEnv(env);
    expect(removed).toContain('LLM_PRIMARY_API_KEY');
    expect(removed).toContain('CHECKPOINT_MONGODB_URI');
    expect(env.LLM_PRIMARY_API_KEY).toBeUndefined();
    expect(env.HMAC_KEY).toBeUndefined();
    expect(env.PATH).toBe('/usr/bin');
    expect(env.VERCEL_ENV).toBe('production');
    expect(env.MONGODB_URI).toBe('mongodb+srv://x');
    expect(env.PORT).toBe('8080');
  });
});

describe('/api/v1/health/worker', () => {
  const invoke = async (router, path) => {
    const app = express();
    app.use('/health', router);
    app.use((err, _req, res, _next) => res.status(err.status ?? 500).json({ error: { code: err.code } }));
    const server = app.listen(0, '127.0.0.1');
    await new Promise((r) => server.once('listening', r));
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/health${path}`);
      return { status: res.status, body: await res.json() };
    } finally {
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  };

  test('returns 200 when worker is alive and 503 when dead without affecting /ready', async () => {
    let alive = true;
    const logger = { error: vi.fn() };
    const router = healthRoutes({
      checks: { db: async () => true },
      workerAlive: async () => alive,
      logger,
    });
    expect((await invoke(router, '/worker')).status).toBe(200);
    alive = false;
    expect((await invoke(router, '/worker')).status).toBe(503);
    expect((await invoke(router, '/ready')).status).toBe(200);
  });
});
