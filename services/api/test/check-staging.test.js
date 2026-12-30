import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { parseArgs, runChecks } from '../../../infra/scripts/check-staging.mjs';
import { createWebServer, securityHeaders } from '../../../infra/web-server/server.mjs';
import { startApi } from '../src/api-runtime.js';
import { createContext, startAiStub } from './helpers.js';
import { PASSWORD, startAccounts } from './people.js';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const DIST = resolve(ROOT, 'apps/web/dist-production');

const serve = async (handler) => {
  const server = createServer(handler);
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(done);
      }),
  };
};

describe('check:staging CLI guards', () => {
  test('refuses credentials on the command line and non-local HTTP', () => {
    expect(() => parseArgs(['--url=https://app.tarq.test', '--password=secret'])).toThrow(/env vars/);
    expect(() => parseArgs(['--url=https://app.tarq.test', '--email=a@b.test'])).toThrow(/env vars/);
    expect(() => parseArgs(['--url=http://app.tarq.test'])).toThrow(/https/);
    expect(() => parseArgs(['--url=http://127.0.0.1:5173', '--allow-http'])).not.toThrow();
  });
});

describe('check:staging against local production build and broken servers', () => {
  let api;
  let web;
  let apiOrigin;
  let webOrigin;
  const mocks = [];

  beforeAll(async () => {
    if (!existsSync(DIST)) throw new Error('Run npm run build:production first: this test checks the finished website');
    const context = await createContext(
      26,
      {
        APP_ENV: 'production',
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://app.tarq.test',
        API_ORIGIN: 'https://api.tarq.test',
        OBJECT_STORAGE_ENDPOINT: 'https://storage.tarq.test',
      },
      { requestsPerMinute: 1000 },
    );
    api = await startApi(context);
    apiOrigin = `http://127.0.0.1:${api.server.address().port}`;
    web = await createWebServer({
      root: DIST,
      apiOrigin,
      storageOrigin: 'https://storage.tarq.example',
      secure: true,
      devPages: false,
    });
    await new Promise((done) => web.listen(0, '127.0.0.1', done));
    webOrigin = `http://127.0.0.1:${web.address().port}`;
  });

  afterAll(async () => {
    for (const mock of mocks) await mock.close();
    if (web) {
      web.closeAllConnections();
      await new Promise((done) => web.close(done));
    }
    await api?.stop();
  });

  test('passes against a clean local production build and API', async () => {
    const result = await runChecks(
      { webOrigin, apiOrigin, allowHttp: true, requestOrigin: 'https://app.tarq.test' },
      {},
    );
    expect(result.lines.filter((line) => line.startsWith('FAIL'))).toEqual([]);
    expect(result.failed).toBe(0);
    expect(result.passed).toBeGreaterThanOrEqual(11);
  });

  test('refuses part 2 authenticated write check against production (/skeleton absent)', async () => {
    const result = await runChecks(
      { webOrigin, apiOrigin, allowHttp: true, requestOrigin: 'https://app.tarq.test' },
      { STAGING_TEST_EMAIL: 'nobody@tarq.test', STAGING_TEST_PASSWORD: 'fake-password-123' },
    );
    expect(result.failed).toBeGreaterThan(0);
    expect(result.lines.join('\n')).toMatch(/FAIL auth\.not_production/);
    expect(result.lines.join('\n')).not.toMatch(/auth\.login/);
  });

  test('fails on at least 6 broken server settings', async () => {
    const goodHeaders = securityHeaders({ apiOrigin, storageOrigin: 'https://storage.tarq.example', secure: true });
    const makeWeb = async ({ stripCsp = false, stripHsts = false, exposeDev = false, exposeMap = false } = {}) => {
      const server = await serve((req, res) => {
        for (const [k, v] of Object.entries(goodHeaders)) {
          if (stripCsp && k === 'Content-Security-Policy') continue;
          if (stripHsts && k === 'Strict-Transport-Security') continue;
          res.setHeader(k, v);
        }
        if (req.url === '/healthz') return res.writeHead(200).end('ok');
        if (req.url === '/about/') return res.writeHead(308, { Location: '/about' }).end();
        if (exposeDev && req.url === '/dev/skeleton') return res.writeHead(200).end('dev');
        if (req.url === '/') return res.writeHead(200).end('<script src="/assets/app.js"></script>');
        if (exposeMap && req.url === '/assets/app.js.map') return res.writeHead(200).end('{}');
        if (req.url === '/assets/app.js') return res.writeHead(200).end('console.log(1);');
        return res.writeHead(404).end();
      });
      mocks.push(server);
      return server.origin;
    };
    const makeApi = async ({ allowEvilCors = false, exposeMetrics = false, exposeAdmin = false } = {}) => {
      const server = await serve((req, res) => {
        if (allowEvilCors && req.headers.origin) {
          res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
        }
        if (req.url?.startsWith('/api/v1/health/')) return res.writeHead(200).end('{"success":true}');
        if (req.url === '/api/v1/auth/refresh') return res.writeHead(401).end();
        if (exposeMetrics && req.url === '/metrics') return res.writeHead(200).end('cpu 1');
        if (exposeAdmin && req.url === '/api/v1/admin/access') return res.writeHead(200).end('{}');
        return res.writeHead(404).end();
      });
      mocks.push(server);
      return server.origin;
    };

    const cases = [
      { web: await makeWeb({ stripCsp: true }), api: await makeApi(), expectFail: 'web.csp' },
      { web: await makeWeb({ stripHsts: true }), api: await makeApi(), expectFail: 'web.headers' },
      { web: await makeWeb({ exposeDev: true }), api: await makeApi(), expectFail: 'web.no_dev_pages' },
      { web: await makeWeb({ exposeMap: true }), api: await makeApi(), expectFail: 'web.no_sourcemaps' },
      { web: await makeWeb(), api: await makeApi({ allowEvilCors: true }), expectFail: 'api.cors_rejects_evil_origin' },
      { web: await makeWeb(), api: await makeApi({ exposeMetrics: true }), expectFail: 'api.metrics_unreachable' },
      { web: await makeWeb(), api: await makeApi({ exposeAdmin: true }), expectFail: 'api.admin_hidden' },
    ];
    for (const item of cases) {
      const result = await runChecks({ webOrigin: item.web, apiOrigin: item.api, allowHttp: true }, {});
      expect(result.failed, `expected ${item.expectFail} to fail`).toBeGreaterThan(0);
      expect(result.lines.join('\n')).toContain(`FAIL ${item.expectFail}:`);
    }
  });
});

describe('check:staging with a test account', () => {
  let ai;
  let app;
  let staging;
  beforeAll(async () => {
    ai = await startAiStub(async ({ body, write, res }) => {
      for (let index = body.resume_from_index; index < 3; index += 1) {
        await new Promise((done) => setTimeout(done, 200));
        write({ type: 'reply.sentence', index, text: 'One.' });
      }
      write({ type: 'done' });
      res.end();
    });
    app = await startAccounts(27, { lifecycle: { available_modes: [] }, env: { AI_SERVICE_URL: ai.url } });
    staging = new URL(app.base).origin;
  });
  afterAll(async () => {
    await app?.stop();
    await ai?.close();
  });

  const check = async (apiOrigin) => {
    const { email } = await app.person();
    const { results } = await runChecks(
      { webOrigin: staging, apiOrigin, allowHttp: true, requestOrigin: 'http://localhost:5173' },
      { STAGING_TEST_EMAIL: email, STAGING_TEST_PASSWORD: PASSWORD },
    );
    return results.filter(({ name }) => name.startsWith('auth.'));
  };

  test('every step works on a server that is not production, and nothing is left behind', async () => {
    const results = await check(staging);
    expect(results.filter(({ ok }) => !ok)).toEqual([]);
    expect(results.map(({ name }) => name)).toEqual([
      'auth.not_production',
      'auth.login',
      'auth.admin_returns_404',
      'auth.setup_is_consistent',
      'auth.draft_create_and_discard',
      'auth.closed_modes_refuse_to_start',
      'auth.sse_unbuffered',
      'auth.logout',
    ]);
    // No mode is open here, whatever config/limits.json says, and each of them was really tried.
    expect(results.find(({ name }) => name === 'auth.closed_modes_refuse_to_start').detail).toBe(
      'refused: solo, duo, group',
    );
    expect(await app.db.collection('debates').countDocuments({ deleted_at: null })).toBe(0);
  });

  test('a proxy that lies about modes or holds events back is caught', async () => {
    const proxy = await serve(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = Object.fromEntries(
        Object.entries(req.headers).filter(([name]) => !['host', 'connection', 'content-length'].includes(name)),
      );
      const answer = await fetch(`${staging}${req.url}`, {
        method: req.method,
        headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      let body = await answer.text(); // Waits for the end, as a buffering proxy does.
      if (req.url.endsWith('/start')) body = '{"success":true,"data":{}}';
      for (const name of ['content-type', 'cache-control', 'set-cookie'])
        if (answer.headers.get(name)) res.setHeader(name, answer.headers.get(name));
      res.writeHead(answer.status).end(body);
    });
    try {
      const failed = (await check(proxy.origin)).filter(({ ok }) => !ok).map(({ name }) => name);
      expect(failed).toEqual(['auth.closed_modes_refuse_to_start', 'auth.sse_unbuffered']);
    } finally {
      await proxy.close();
    }
  });

  test('accepts website and api on the same origin like Vercel rewrites', async () => {
    const webHeaders = securityHeaders({
      apiOrigin: 'https://tarq.vercel.app',
      storageOrigin: 'https://s3.ap-south-1.amazonaws.com',
      secure: true,
    });
    const combined = await serve(async (req, res) => {
      if (req.url?.startsWith('/api/v1/')) {
        const answer = await fetch(`${staging}${req.url}`, {
          method: req.method,
          headers: Object.fromEntries(
            Object.entries(req.headers).filter(([name]) => !['host', 'connection', 'content-length'].includes(name)),
          ),
        });
        for (const [k, v] of answer.headers) if (k !== 'content-encoding') res.setHeader(k, v);
        res.writeHead(answer.status).end(await answer.text());
        return;
      }
      for (const [k, v] of Object.entries(webHeaders)) res.setHeader(k, v);
      if (req.url === '/healthz') return res.writeHead(200).end('ok');
      if (req.url === '/about/') return res.writeHead(308, { Location: '/about' }).end();
      if (req.url === '/') return res.writeHead(200).end('<script src="/assets/app.js"></script>');
      if (req.url === '/assets/app.js') return res.writeHead(200).end('void 0;');
      res.writeHead(404).end();
    });
    try {
      const result = await runChecks(
        {
          webOrigin: combined.origin,
          apiOrigin: combined.origin,
          allowHttp: true,
          requestOrigin: 'http://localhost:5173',
        },
        {},
      );
      expect(result.lines.filter((line) => line.startsWith('FAIL'))).toEqual([]);
      expect(result.failed).toBe(0);
    } finally {
      await combined.close();
    }
  });
});
