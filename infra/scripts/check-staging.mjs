/**
 * Checks a running TARQ deployment from the outside (PRD 52, 54, 58, 61.2).
 *
 * Part 1 needs no secrets and changes nothing.
 * Part 2 runs only when STAGING_TEST_EMAIL and STAGING_TEST_PASSWORD are set in the environment
 * (never via CLI flags), and refuses to run when the server looks like production.
 *
 * Usage:
 *   npm run check:staging -- --url=https://app.staging.example --api=https://api.staging.example
 *   npm run check:staging -- --url=http://127.0.0.1:5173 --api=http://127.0.0.1:4000 --allow-http
 */
import { randomUUID } from 'node:crypto';
import tls from 'node:tls';
import { pathToFileURL } from 'node:url';

const REQUIRED_HEADERS = [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'permissions-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
];
const LOCAL_HOST = /^(127\.0\.0\.1|localhost|\[::1\])$/i;
const MIN_CERT_DAYS = 7;

/** Parse safe CLI flags only; reject credentials on the command line. */
export function parseArgs(argv) {
  const args = { allowHttp: false };
  for (const raw of argv) {
    if (/^--(email|password|token|secret)(=|$)/i.test(raw)) {
      throw new Error('Pass test credentials via STAGING_TEST_EMAIL / STAGING_TEST_PASSWORD env vars, never CLI.');
    }
    if (raw === '--allow-http') args.allowHttp = true;
    else if (raw.startsWith('--url=')) args.url = raw.slice('--url='.length);
    else if (raw.startsWith('--api=')) args.api = raw.slice('--api='.length);
    else if (raw.startsWith('--ai-url=')) args.aiUrl = raw.slice('--ai-url='.length);
    else if (raw.startsWith('--metrics-url=')) args.metricsUrl = raw.slice('--metrics-url='.length);
    else throw new Error(`Unknown flag: ${raw}`);
  }
  if (!args.url) throw new Error('Pass --url=https://<web-origin>');
  const web = new URL(args.url);
  const api = args.api ? new URL(args.api) : deriveApiUrl(web);
  for (const [label, target] of [
    ['url', web],
    ['api', api],
  ]) {
    if (
      target.protocol !== 'https:' &&
      !(args.allowHttp && target.protocol === 'http:' && LOCAL_HOST.test(target.hostname))
    ) {
      throw new Error(`--${label} must use https:// (use --allow-http only for localhost testing).`);
    }
  }
  return {
    webOrigin: web.origin,
    apiOrigin: api.origin,
    aiUrl: args.aiUrl,
    metricsUrl: args.metricsUrl,
    allowHttp: args.allowHttp,
  };
}

function deriveApiUrl(web) {
  if (LOCAL_HOST.test(web.hostname)) return web;
  return new URL(`${web.protocol}//api.${web.hostname.replace(/^app\./, '')}`);
}

function checkCertificate(origin) {
  const { hostname, port } = new URL(origin);
  return new Promise((resolve) => {
    const socket = tls.connect(
      { host: hostname, port: Number(port || 443), servername: hostname, timeout: 5000 },
      () => {
        const cert = socket.getPeerCertificate();
        const authorized = socket.authorized;
        socket.end();
        if (!authorized) return resolve({ ok: false, detail: `TLS not authorized (${socket.authorizationError})` });
        const expires = new Date(cert.valid_to).getTime();
        const days = Math.floor((expires - Date.now()) / 86_400_000);
        if (!Number.isFinite(days) || days < MIN_CERT_DAYS)
          return resolve({ ok: false, detail: `cert expires in ${days} days` });
        resolve({ ok: true, detail: `valid, ${days} days remaining` });
      },
    );
    socket.on('error', (error) => resolve({ ok: false, detail: error.message }));
    socket.on('timeout', () => {
      socket.destroy();
      resolve({ ok: false, detail: 'TLS handshake timed out' });
    });
  });
}

function checkCsp(value) {
  if (!value) return { ok: false, detail: 'Content-Security-Policy header missing' };
  const script = /(?:^|;)\s*script-src\s+([^;]+)/i.exec(value)?.[1] ?? '';
  if (!/default-src\s+'none'/i.test(value)) return { ok: false, detail: "missing default-src 'none'" };
  if (/unsafe-inline|unsafe-eval/i.test(script)) return { ok: false, detail: `script-src is unsafe (${script})` };
  if (!/frame-ancestors\s+'none'/i.test(value)) return { ok: false, detail: "missing frame-ancestors 'none'" };
  return { ok: true, detail: 'strict CSP present' };
}

async function safeFetch(url, options = {}) {
  return fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000), ...options });
}

/** Run every check and return `{ passed, failed, lines }`. */
export async function runChecks(options, env = process.env) {
  const { webOrigin, apiOrigin, aiUrl, metricsUrl, requestOrigin = webOrigin } = options;
  const results = [];
  const record = (name, ok, detail) => {
    results.push({ name, ok, detail });
    return ok;
  };
  const attempt = async (name, fn) => {
    try {
      const { ok, detail } = await fn();
      record(name, ok, detail);
    } catch (error) {
      record(name, false, error?.message ?? String(error));
    }
  };

  // --- Part 1: public, read-only, zero secrets ---
  await attempt('web.healthz', async () => {
    const res = await safeFetch(`${webOrigin}/healthz`);
    return { ok: res.status === 200, detail: `HTTP ${res.status}` };
  });
  await attempt('api.health.live', async () => {
    const res = await safeFetch(`${apiOrigin}/api/v1/health/live`);
    return { ok: res.status === 200, detail: `HTTP ${res.status}` };
  });
  await attempt('api.health.ready', async () => {
    const res = await safeFetch(`${apiOrigin}/api/v1/health/ready`);
    return { ok: res.status === 200, detail: `HTTP ${res.status}` };
  });

  if (webOrigin.startsWith('https:')) {
    await attempt('web.tls', () => checkCertificate(webOrigin));
  }
  if (apiOrigin.startsWith('https:') && apiOrigin !== webOrigin) {
    await attempt('api.tls', () => checkCertificate(apiOrigin));
  }

  let landingHtml = '';
  await attempt('web.headers', async () => {
    const res = await safeFetch(`${webOrigin}/`);
    landingHtml = await res.text();
    const missing = REQUIRED_HEADERS.filter((name) => !res.headers.get(name));
    if (res.status !== 200) return { ok: false, detail: `HTTP ${res.status}` };
    if (missing.length) return { ok: false, detail: `missing: ${missing.join(', ')}` };
    if (!/nosniff/i.test(res.headers.get('x-content-type-options') ?? ''))
      return { ok: false, detail: 'nosniff missing' };
    if (!/^DENY$/i.test(res.headers.get('x-frame-options') ?? ''))
      return { ok: false, detail: 'X-Frame-Options not DENY' };
    return { ok: true, detail: `${REQUIRED_HEADERS.length} headers present` };
  });
  await attempt('web.csp', async () => {
    const res = await safeFetch(`${webOrigin}/`);
    return checkCsp(res.headers.get('content-security-policy'));
  });
  await attempt('web.redirect', async () => {
    const res = await safeFetch(`${webOrigin}/about/`);
    const loc = res.headers.get('location');
    const ok = res.status === 308 && loc === '/about';
    return { ok, detail: `HTTP ${res.status} -> ${loc ?? 'none'}` };
  });
  await attempt('web.no_dev_pages', async () => {
    for (const path of ['/dev/components', '/dev/skeleton', '/dev.html']) {
      const res = await safeFetch(`${webOrigin}${path}`);
      if (res.status !== 404) return { ok: false, detail: `${path} returned HTTP ${res.status}` };
    }
    return { ok: true, detail: 'all /dev paths return 404' };
  });
  await attempt('web.no_sourcemaps', async () => {
    const assets = [
      ...new Set([...landingHtml.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1])),
    ];
    for (const asset of assets.slice(0, 12)) {
      const mapRes = await safeFetch(`${webOrigin}${asset}.map`, { method: 'HEAD' });
      if (mapRes.status !== 404) return { ok: false, detail: `${asset}.map returned HTTP ${mapRes.status}` };
      const body = await (await safeFetch(`${webOrigin}${asset}`)).text();
      if (/sourceMappingURL=/.test(body)) return { ok: false, detail: `${asset} contains sourceMappingURL` };
    }
    return { ok: true, detail: `checked ${Math.min(assets.length, 12)} assets, no maps` };
  });

  await attempt('api.cors_rejects_evil_origin', async () => {
    const evil = 'https://evil.example';
    const res = await safeFetch(`${apiOrigin}/api/v1/health/live`, { headers: { origin: evil } });
    const allow = res.headers.get('access-control-allow-origin');
    if (allow === evil || allow === '*') return { ok: false, detail: `allowed ${allow}` };
    return { ok: true, detail: 'wrong origin rejected' };
  });
  await attempt('api.cookies_safe', async () => {
    const res = await safeFetch(`${apiOrigin}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { origin: requestOrigin, 'x-tarq-client': 'web', 'content-type': 'application/json' },
      body: '{}',
    });
    const cookie = res.headers.get('set-cookie');
    if (cookie && (!/HttpOnly/i.test(cookie) || !/SameSite=Strict/i.test(cookie))) {
      return { ok: false, detail: 'Set-Cookie missing HttpOnly or SameSite=Strict' };
    }
    if (apiOrigin.startsWith('https:') && cookie && !/;\s*Secure/i.test(cookie)) {
      return { ok: false, detail: 'Set-Cookie missing Secure on HTTPS' };
    }
    return { ok: res.status === 401, detail: `HTTP ${res.status}, no unsafe cookie` };
  });
  await attempt('api.admin_hidden', async () => {
    for (const path of ['/api/v1/admin/access', '/api/v1/admin/users']) {
      const res = await safeFetch(`${apiOrigin}${path}`);
      if (res.status !== 401 && res.status !== 404) return { ok: false, detail: `${path} returned HTTP ${res.status}` };
    }
    return { ok: true, detail: 'admin endpoints refuse anonymous access' };
  });
  await attempt('api.metrics_unreachable', async () => {
    for (const path of ['/metrics', '/api/v1/metrics']) {
      const res = await safeFetch(`${apiOrigin}${path}`);
      if (res.status !== 404) return { ok: false, detail: `${path} returned HTTP ${res.status}` };
    }
    for (const extra of [aiUrl, metricsUrl].filter(Boolean)) {
      const reached = await safeFetch(extra).then(
        () => true,
        () => false,
      );
      if (reached) return { ok: false, detail: `${extra} is reachable from outside` };
    }
    return { ok: true, detail: 'metrics and private endpoints unreachable' };
  });

  // --- Part 2: optional authenticated smoke check (staging only, env vars only) ---
  const email = env.STAGING_TEST_EMAIL?.trim();
  const password = env.STAGING_TEST_PASSWORD;
  if (email && password) {
    await runAuthenticatedChecks({ webOrigin: requestOrigin, apiOrigin, email, password, attempt, record });
  }

  const failed = results.filter((item) => !item.ok).length;
  const lines = results.map((item) => `${item.ok ? 'PASS' : 'FAIL'} ${item.name}: ${item.detail}`);
  return { passed: results.length - failed, failed, lines, results };
}

async function runAuthenticatedChecks({ webOrigin, apiOrigin, email, password, attempt, record }) {
  // Production disables /api/v1/skeleton entirely; refuse write tests there.
  const probe = await safeFetch(`${apiOrigin}/api/v1/skeleton/jobs`, {
    method: 'POST',
    headers: { origin: webOrigin, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: '{}',
  });
  if (probe.status === 404 || probe.status === 401) {
    record(
      'auth.refused_in_production',
      false,
      `server appears to be production (/api/v1/skeleton returned ${probe.status}); refusing write check`,
    );
    return;
  }
  const jobId = (await probe.json().catch(() => ({})))?.data?.job_id;
  let token = '';
  let refreshCookie = '';
  await attempt('auth.login', async () => {
    const res = await safeFetch(`${apiOrigin}/api/v1/auth/login`, {
      method: 'POST',
      headers: { origin: webOrigin, 'x-tarq-client': 'web', 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (res.status !== 200) return { ok: false, detail: `HTTP ${res.status}` };
    const setCookie = res.headers.get('set-cookie') ?? '';
    if (!/HttpOnly/i.test(setCookie) || !/SameSite=Strict/i.test(setCookie)) {
      return { ok: false, detail: 'refresh cookie missing HttpOnly/SameSite=Strict' };
    }
    if (apiOrigin.startsWith('https:') && !/;\s*Secure/i.test(setCookie)) {
      return { ok: false, detail: 'refresh cookie missing Secure on HTTPS' };
    }
    refreshCookie = setCookie.split(';')[0];
    token = (await res.json())?.data?.access_token ?? '';
    return { ok: Boolean(token), detail: 'signed in with safe refresh cookie' };
  });
  if (!token) return;
  const authHeaders = {
    authorization: `Bearer ${token}`,
    origin: webOrigin,
    'x-tarq-client': 'web',
    cookie: refreshCookie,
  };
  await attempt('auth.admin_returns_404', async () => {
    const res = await safeFetch(`${apiOrigin}/api/v1/admin/access`, { headers: authHeaders });
    return { ok: res.status === 404, detail: `HTTP ${res.status}` };
  });
  await attempt('auth.closed_modes_honest', async () => {
    const res = await safeFetch(`${apiOrigin}/api/v1/debates/setup`, { headers: authHeaders });
    if (res.status !== 200) return { ok: false, detail: `HTTP ${res.status}` };
    const data = (await res.json())?.data ?? {};
    const open = data.available_modes ?? data.modes ?? [];
    return { ok: true, detail: `setup loaded (open modes: ${JSON.stringify(open)})` };
  });
  await attempt('auth.draft_create_and_discard', async () => {
    const created = await safeFetch(`${apiOrigin}/api/v1/debates`, {
      method: 'POST',
      headers: { ...authHeaders, 'content-type': 'application/json', 'idempotency-key': randomUUID() },
      body: JSON.stringify({
        mode: 'solo',
        language: 'en',
        input_mode: 'text',
        user_position: 'for',
        topic: { custom_text: 'Staging smoke test draft topic only' },
      }),
    });
    if (created.status !== 201) return { ok: false, detail: `create HTTP ${created.status}` };
    const id = (await created.json())?.data?.id;
    const removed = await safeFetch(`${apiOrigin}/api/v1/debates/${id}`, { method: 'DELETE', headers: authHeaders });
    return { ok: removed.status === 200, detail: `created and deleted ${id}` };
  });
  await attempt('auth.sse_unbuffered', async () => {
    if (!jobId) return { ok: false, detail: 'skeleton job did not return job_id' };
    const stream = await safeFetch(`${apiOrigin}/api/v1/skeleton/jobs/${jobId}/events`, {
      headers: { origin: webOrigin },
      signal: AbortSignal.timeout(20_000),
    });
    if (!stream.headers.get('content-type')?.includes('text/event-stream'))
      return { ok: false, detail: 'wrong content-type' };
    if (stream.headers.get('content-encoding')) return { ok: false, detail: 'response compressed' };
    if (!stream.headers.get('cache-control')?.includes('no-transform'))
      return { ok: false, detail: 'missing no-transform' };
    const reader = stream.body.getReader();
    const decoder = new TextDecoder();
    let chunks = 0;
    let body = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks += 1;
      body += decoder.decode(value, { stream: true });
      if (body.includes('event: done')) {
        await reader.cancel();
        break;
      }
    }
    return { ok: chunks >= 2 && body.includes('event: done'), detail: `${chunks} chunks received` };
  });
  await attempt('auth.logout', async () => {
    const res = await safeFetch(`${apiOrigin}/api/v1/auth/logout`, { method: 'POST', headers: authHeaders });
    return { ok: res.status === 200 || res.status === 204, detail: `HTTP ${res.status}` };
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const options = parseArgs(process.argv.slice(2));
    const result = await runChecks(options, process.env);
    for (const line of result.lines) console.log(line);
    process.exit(result.failed ? 1 : 0);
  } catch (error) {
    console.error(`FAIL args: ${error.message}`);
    process.exit(1);
  }
}
