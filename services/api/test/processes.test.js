import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { startApi } from '../src/api-runtime.js';
import { startWorker } from '../src/worker-runtime.js';
import { createContext, readEvents, sentences, startAiStub, until } from './helpers.js';

let ai;
let api;
let context;
let script;
let origin;
const children = new Set();
beforeAll(async () => {
  ai = await startAiStub((call) => script(call));
  context = await createContext(6, { AI_SERVICE_URL: ai.url }, { requestsPerMinute: 10_000 });
  api = await startApi(context);
  origin = `http://127.0.0.1:${api.server.address().port}`;
});
afterEach(() => children.forEach((child) => child.kill('SIGKILL')));
afterAll(async () => {
  await api?.stop();
  await ai?.close();
});

const path = '/api/v1/skeleton/jobs';
const create = async () => {
  const response = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'idempotency-key': randomUUID() },
    body: '{}',
  });
  return (await response.json()).data.job_id;
};
const read = async (id) => (await (await fetch(`${origin}${path}/${id}`)).json()).data;

const startWorkerProcess = () => {
  const { PATH, SYSTEMROOT, TEMP } = process.env;
  const child = spawn(process.execPath, ['src/worker.js'], {
    env: { PATH, SYSTEMROOT, TEMP, ...context.processEnv, LOG_LEVEL: 'info' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(child);
  let output = '';
  child.stdout.on('data', (data) => (output += data));
  child.stderr.on('data', (data) => (output += data));
  child.once('exit', () => children.delete(child));
  return { child, started: () => until(() => output.includes('process.started')), log: () => output };
};

test('killing the worker process in the middle of a job loses nothing and repeats nothing (JOB-03)', async () => {
  let calls = 0;
  script = ({ body, write, res }) => {
    calls += 1;
    write({ type: 'stage', stage: 'generating_response' });
    if (calls === 1) {
      write({ type: 'reply.sentence', index: 0, text: sentences[0] });
      return; // The first worker is left waiting for sentence two, and dies there.
    }
    for (let index = body.resume_from_index; index < 3; index += 1)
      write({ type: 'reply.sentence', index, text: sentences[index] });
    write({ type: 'done' });
    res.end();
  };
  const first = startWorkerProcess();
  await first.started();
  const id = await create();
  // One browser stays connected the whole time and must not notice more than a pause.
  const watching = readEvents(`${origin}${path}/${id}/events`, { stop: (events) => events.at(-1).event === 'done' });
  await until(async () => (await read(id)).sentences.length === 1);

  first.child.kill('SIGKILL');
  await until(() => first.child.exitCode !== null || first.child.signalCode !== null);
  expect((await read(id)).status).toBe('running');

  const second = startWorkerProcess();
  await second.started();
  const job = await until(
    async () => {
      const current = await read(id);
      return current.status === 'completed' && current;
    },
    { timeout: 40_000, every: 100 },
  );
  expect(job.sentences.map(({ text }) => text)).toEqual(sentences);
  expect(ai.calls.map(({ body }) => body.resume_from_index)).toEqual([0, 1]);

  const { events } = await watching;
  expect(events.filter(({ event }) => event === 'done')).toHaveLength(1);
  const live = events.filter(({ event }) => event === 'reply.delta').map(({ data }) => data.index);
  const fromState = events.findLast(({ event }) => event === 'state').data.job.sentences.map(({ index }) => index);
  expect([...fromState, ...live]).toEqual([0, 1, 2]);
  for (const log of [first.log(), second.log()]) for (const text of sentences) expect(log).not.toContain(text);
}, 60_000);

test('a process with bad settings explains itself and does not start', async () => {
  const { PATH, SYSTEMROOT } = process.env;
  const child = spawn(process.execPath, ['src/worker.js'], { env: { PATH, SYSTEMROOT, APP_ENV: 'nowhere' } });
  let output = '';
  child.stderr.on('data', (data) => (output += data));
  const code = await new Promise((resolve) => child.once('exit', resolve));
  expect(code).toBe(1);
  expect(output).toMatch(/worker did not start[\s\S]*MONGODB_URI/);
});

/**
 * The proxy question answered without measuring time: sentence two is only written after sentence one has come out of
 * the proxy. A proxy that holds data back can never get past the first step.
 */
async function arrivesOneByOne(proxyOrigin, patience = 4000) {
  const release = Array.from({ length: 3 }, () => Promise.withResolvers());
  script = async ({ write, res }) => {
    write({ type: 'stage', stage: 'generating_response' });
    for (let index = 0; index < 3; index += 1) {
      await release[index].promise;
      write({ type: 'reply.sentence', index, text: sentences[index] });
    }
    write({ type: 'done' });
    res.end();
  };
  const id = await create();
  const received = [];
  const reading = readEvents(`${proxyOrigin}${path}/${id}/events`, {
    stop: (events) => {
      const { event, data } = events.at(-1);
      if (event === 'state') release[0].resolve();
      if (event === 'reply.delta') {
        received.push(data.index);
        release[data.index + 1]?.resolve();
      }
      return event === 'done';
    },
  });
  const outcome = await Promise.race([
    reading.then(() => 'complete'),
    new Promise((resolve) => setTimeout(resolve, patience, 'held back')),
  ]);
  release.forEach(({ resolve }) => resolve());
  await reading;
  return { outcome, received };
}

const startProxy = async (relay) => {
  const server = createServer((req, res) => {
    const upstream = request(`${origin}${req.url}`, { method: req.method, headers: req.headers }, (reply) =>
      relay(reply, res),
    );
    req.pipe(upstream);
    res.on('close', () => upstream.destroy());
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => {
      server.closeAllConnections();
      return new Promise((resolve) => server.close(resolve));
    },
  };
};

describe('live events through a proxy (EVENT-05)', () => {
  let worker;
  let proxy;
  beforeAll(async () => {
    worker = await startWorker(context);
  });
  afterEach(() => proxy?.close());
  afterAll(() => worker?.stop());

  test('a proxy that passes data on delivers every sentence as it is written', async () => {
    proxy = await startProxy((reply, res) => {
      res.writeHead(reply.statusCode, reply.headers);
      reply.pipe(res);
    });
    expect(await arrivesOneByOne(proxy.url)).toEqual({ outcome: 'complete', received: [0, 1, 2] });
  });

  test('this check does notice a proxy that buffers', async () => {
    proxy = await startProxy((reply, res) => {
      const held = [];
      reply.on('data', (chunk) => held.push(chunk));
      reply.on('end', () => res.writeHead(reply.statusCode, reply.headers).end(Buffer.concat(held)));
    });
    // The buffering proxy releases everything when the api closes the stream, so the run itself still ends.
    expect((await arrivesOneByOne(proxy.url, 1500)).outcome).toBe('held back');
  });

  // Needs Docker on Linux, so it runs in CI. Set TEST_NGINX=1 to run it elsewhere.
  test.runIf(process.env.TEST_NGINX)(
    'nginx with infra/nginx/dev-proxy.conf passes events on',
    async () => {
      const folder = await mkdtemp(join(tmpdir(), 'tarq-nginx-'));
      const conf = await readFile(new URL('../../../infra/nginx/dev-proxy.conf', import.meta.url), 'utf8');
      const file = join(folder, 'default.conf');
      await writeFile(file, conf.replace('server api:4000;', `server 127.0.0.1:${new URL(origin).port};`), {
        mode: 0o644,
      });
      const image = /image: (nginxinc\S+)/.exec(
        await readFile(new URL('../../../docker-compose.yml', import.meta.url), 'utf8'),
      )[1];
      const child = spawn('docker', [
        'run',
        '--rm',
        '--name',
        'tarq-nginx-test',
        '--network',
        'host',
        '-v',
        `${file}:/etc/nginx/conf.d/default.conf:ro`,
        image,
      ]);
      try {
        await until(
          () =>
            fetch('http://127.0.0.1:8080/api/v1/health/live').then(
              (response) => response.ok,
              () => false,
            ),
          { timeout: 60_000, every: 250 },
        );
        expect(await arrivesOneByOne('http://127.0.0.1:8080')).toEqual({ outcome: 'complete', received: [0, 1, 2] });
      } finally {
        child.kill('SIGTERM');
        await rm(folder, { recursive: true, force: true });
      }
    },
    90_000,
  );
});
