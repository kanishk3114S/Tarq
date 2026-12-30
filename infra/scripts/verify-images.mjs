/**
 * Verifies production behaviour of the built Docker images inside CI (PRD 52, 54.3, AI-02, EVENT-05).
 * Requires Docker Compose already running (`docker compose --profile proxy up -d --build --wait`).
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const run = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
/** Thrown, not `process.exit`, so what was started is also stopped. */
const fail = (message) => {
  throw new Error(`FAIL: ${message}`);
};
const ok = (message) => console.log(`PASS: ${message}`);

// 1. No container runs as root.
for (const service of ['api', 'worker', 'web', 'ai']) {
  const uid = run('docker', ['compose', 'exec', '-T', service, 'id', '-u']);
  if (uid === '0') fail(`${service} runs as root (uid 0)`);
  ok(`${service} runs as non-root (uid ${uid})`);
}

// 2. No .env or source map files inside the images.
for (const service of ['api', 'worker', 'web', 'ai']) {
  const findScript =
    "import os,sys; hits=[os.path.join(r,f) for r,_,fs in os.walk('/app') for f in fs if f=='.env' or f.endswith('.map')]; sys.exit(1) if hits else None";
  const check =
    service === 'ai'
      ? ['python', '-c', findScript]
      : [
          'node',
          '-e',
          "const fs=require('node:fs'),p=require('node:path');const hits=[];const walk=(d)=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name==='node_modules'||e.name==='.venv')continue;const f=p.join(d,e.name);if(e.isDirectory())walk(f);else if(e.name==='.env'||e.name.endsWith('.map'))hits.push(f);}};walk('/app');if(hits.length){console.error(hits.join('\\n'));process.exit(1);}",
        ];
  run('docker', ['compose', 'exec', '-T', service, ...check]);
  ok(`${service} image contains no .env or .map files`);
}

// 3. Security headers on the real web server.
const webRes = await fetch('http://127.0.0.1:5173/');
if (!webRes.ok) fail(`web / returned ${webRes.status}`);
for (const header of [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
  'permissions-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
]) {
  if (!webRes.headers.get(header)) fail(`web response missing ${header}`);
}
ok('web server sends all required security headers');

// 4. Production web build omits /dev pages completely.
run('docker', [
  'build',
  '--build-arg',
  'VITE_APP_ENV=production',
  '--build-arg',
  'VITE_API_BASE_URL=https://api.tarq.example/api/v1',
  '-f',
  'infra/docker/web.Dockerfile',
  '-t',
  'tarq-web-prod-check',
  '.',
]);
const prodId = run('docker', [
  'run',
  '-d',
  '--rm',
  '-p',
  '127.0.0.1:5174:5173',
  '-e',
  'APP_ENV=production',
  '-e',
  'API_ORIGIN=https://api.tarq.example',
  '-e',
  'STORAGE_ORIGIN=https://storage.tarq.example',
  'tarq-web-prod-check',
]);
try {
  let ready = false;
  for (let i = 0; i < 30; i += 1) {
    try {
      ready = (await fetch('http://127.0.0.1:5174/healthz')).ok;
      if (ready) break;
    } catch {
      // Wait for server startup.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!ready) fail('production web container did not become healthy');
  for (const path of ['/dev/components', '/dev/skeleton', '/dev.html']) {
    const res = await fetch(`http://127.0.0.1:5174${path}`);
    if (res.status !== 404) fail(`production web ${path} returned ${res.status}, expected 404`);
  }
  ok('production web build returns 404 for /dev pages');
} finally {
  run('docker', ['stop', prodId]);
}

// 5. ai and metrics are unreachable from outside.
for (const url of ['http://127.0.0.1:8000/health/live', 'http://127.0.0.1:9090/metrics']) {
  let reached = false;
  try {
    await fetch(url, { signal: AbortSignal.timeout(2000) });
    reached = true;
  } catch {
    reached = false;
  }
  if (reached) fail(`${url} should not be reachable from outside`);
}
for (const url of ['http://127.0.0.1:4000/metrics', 'http://127.0.0.1:8080/metrics']) {
  const res = await fetch(url);
  if (res.status !== 404) fail(`${url} returned ${res.status}, expected 404`);
}
ok('ai and metrics are unreachable from outside');

// 6. Live events arrive one by one through nginx proxy.
const created = await fetch('http://127.0.0.1:8080/api/v1/skeleton/jobs', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
  body: '{}',
});
if (!created.ok) fail(`proxy POST skeleton job returned ${created.status}`);
const { job_id: jobId } = (await created.json()).data;
const stream = await fetch(`http://127.0.0.1:8080/api/v1/skeleton/jobs/${jobId}/events`, {
  signal: AbortSignal.timeout(30_000),
});
if (!stream.headers.get('content-type')?.includes('text/event-stream')) fail('SSE content-type wrong');
if (!stream.headers.get('cache-control')?.includes('no-transform')) fail('SSE cache-control missing no-transform');
if (stream.headers.get('content-encoding')) fail('SSE response must not be compressed');
const reader = stream.body.getReader();
const decoder = new TextDecoder();
let chunks = 0;
let firstAt = 0;
let text = '';
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  chunks += 1;
  firstAt ||= performance.now();
  text += decoder.decode(value, { stream: true });
  if (text.includes('event: done')) {
    await reader.cancel();
    break;
  }
}
if (chunks < 2 || !text.includes('event: done')) fail(`SSE stream did not arrive incrementally (${chunks} chunks)`);
// The stand-in writes one sentence every 0.35 s. All at the end means that something held them back.
const spreadMs = performance.now() - firstAt;
if (spreadMs < 300) fail(`live events were held back (all within ${Math.round(spreadMs)} ms)`);
ok(`live events streamed incrementally through nginx (${chunks} chunks)`);

// 7. Stop signal leaves no running job lost and exits cleanly.
const stopJobRes = await fetch('http://127.0.0.1:4000/api/v1/skeleton/jobs', {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
  body: JSON.stringify({ pace: 'slow' }),
});
if (!stopJobRes.ok) fail(`POST skeleton job returned ${stopJobRes.status}`);
const { job_id: stopJobId } = (await stopJobRes.json()).data;
const stopJob = async () =>
  (await (await fetch(`http://127.0.0.1:4000/api/v1/skeleton/jobs/${stopJobId}`)).json()).data;
let before = await stopJob();
for (let i = 0; i < 100 && before.status !== 'running'; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 50));
  before = await stopJob();
}
if (before.status !== 'running') fail(`the job was ${before.status} when the worker had to stop, expected running`);
run('docker', ['compose', 'stop', '-t', '65', 'worker']);
const workerLogs = run('docker', ['compose', 'logs', '--no-color', 'worker']);
if (!workerLogs.includes('process.stopped')) fail('worker did not log clean process.stopped on SIGTERM');
run('docker', ['compose', 'start', 'worker']);
let finished = false;
for (let i = 0; i < 40; i += 1) {
  if ((await stopJob()).status === 'completed') {
    finished = true;
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!finished) fail('job started before worker SIGTERM did not finish cleanly');
ok('worker stopped cleanly on SIGTERM and no job was lost');

// 8. Vercel container settings: api and ai share PORT=8080, run non-root, and api stops within 30 s (ADR-0032).
const apiStopStart = performance.now();
run('docker', ['compose', 'stop', '-t', '30', 'api']);
const apiStopMs = Math.round(performance.now() - apiStopStart);
if (apiStopMs >= 30_000) fail(`api stop took ${apiStopMs} ms, expected < 30000 ms`);
const apiLogs = run('docker', ['compose', 'logs', '--no-color', 'api']);
if (!apiLogs.includes('process.stopped')) fail('api did not log clean process.stopped on SIGTERM');
run('docker', ['compose', 'start', 'api']);
ok(`api stopped cleanly in ${apiStopMs} ms (< 30 s Vercel container limit)`);
