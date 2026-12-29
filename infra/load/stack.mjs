/** Api, worker and Python as real processes with their own stores and stand-in models, for measuring. */
import { execFile, execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { parseEnv, promisify } from 'node:util';
import { fillSecrets, pythonPath, root, serviceEnv } from '../scripts/env.mjs';
import { startLocalInfra } from '../scripts/local-infra.mjs';
import { startMail } from '../scripts/local-mail.mjs';
import { startStorage } from '../scripts/local-storage.mjs';

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
const isReady = (url) =>
  fetch(url).then(
    ({ ok }) => ok,
    () => false,
  );

/** On Windows a virtual environment starts Python through a small program, and the real one is its child. */
function realPid(pid) {
  if (process.platform !== 'win32') return pid;
  const query = `(Get-CimInstance Win32_Process -Filter 'ParentProcessId=${pid}' | Where-Object Name -eq 'python.exe').ProcessId`;
  return Number(execFileSync('powershell', ['-NoProfile', '-Command', query]).toString().trim()) || pid;
}

const run = promisify(execFile);
/** Working memory of a process in MB. It never blocks, or it would slow down what is being measured. @param {number} pid */
async function memoryOf(pid) {
  const [command, args] =
    process.platform === 'win32'
      ? ['tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']]
      : ['ps', ['-o', 'rss=', '-p', String(pid)]];
  const { stdout } = await run(command, args);
  return Math.round(Number((stdout.trim().split('","').at(-1) ?? '').replace(/\D/g, '')) / 1024);
}

/**
 * @param {Record<string, string>} [changes] More environment. Live providers cannot be switched on here.
 * @param {number} [apis] How many api processes share the work, as behind a load balancer.
 */
export async function startStack(changes = {}, apis = 1) {
  const [infra, mail, storage] = await Promise.all([startLocalInfra(), startMail(), startStorage()]);
  const [apiPort, aiPort, apiMetrics, workerMetrics] = await Promise.all([1, 2, 3, 4].map(freePort));
  const others = await Promise.all(Array.from({ length: apis - 1 }, () => Promise.all([freePort(), freePort()])));
  const mongodb = new URL(infra.mongodbUri);
  mongodb.pathname = '/load';
  const checkpoints = new URL(infra.mongodbUri);
  checkpoints.pathname = '/load_checkpoints';
  const env = {
    ...parseEnv(await fillSecrets(readFileSync(`${root}.env.example`, 'utf8'))),
    APP_ENV: 'ci',
    LOG_LEVEL: 'error',
    AI_LOG_LEVEL: 'error',
    PORT: String(apiPort),
    AI_PORT: String(aiPort),
    API_ORIGIN: `http://127.0.0.1:${apiPort}`,
    AI_SERVICE_URL: `http://127.0.0.1:${aiPort}`,
    MONGODB_URI: mongodb.href,
    REDIS_URL: `${infra.redisUrl}/0`,
    REDIS_CACHE_URL: `${infra.redisUrl}/1`,
    EMAIL_SMTP_URL: mail.smtpUrl,
    OBJECT_STORAGE_ENDPOINT: storage.url,
    OPEN_MODES: 'solo,duo,group',
    CHECKPOINT_MONGODB_URI: checkpoints.href,
    ...changes,
    ALLOW_LIVE_PROVIDERS: 'false',
  };
  const errors = [];
  const children = {};
  const start = (name, command, args, options) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
    const keep = (data) => errors.length < 50 && errors.push(`${name}: ${data.toString().slice(0, 600)}`);
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    children[name] = child;
  };
  const node = (name, file, port, more = {}) =>
    start(name, process.execPath, [file], {
      cwd: `${root}services/api`,
      env: { ...serviceEnv('node', env), METRICS_PORT: String(port), ...more },
    });
  start('ai', pythonPath, ['-m', 'app.main'], { cwd: `${root}services/ai`, env: serviceEnv('ai', env) });
  node('api', 'src/server.js', apiMetrics);
  others.forEach(([port, metrics], index) =>
    node(`api_${index + 2}`, 'src/server.js', metrics, { PORT: String(port) }),
  );
  node('worker', 'src/worker.js', workerMetrics);

  async function stop() {
    await Promise.all(
      Object.values(children).map(
        (child) =>
          new Promise((resolve) => {
            if (child.exitCode !== null) resolve();
            child.once('exit', resolve);
            child.kill();
          }),
      ),
    );
    await Promise.all([infra.stop(), mail.stop(), storage.stop()]);
  }
  const deadline = Date.now() + 40_000;
  const origins = [apiPort, ...others.map(([port]) => port)].map((port) => `http://127.0.0.1:${port}`);
  const doors = [...origins.map((origin) => `${origin}/api/v1/health/ready`), `${env.AI_SERVICE_URL}/health/live`];
  while (!(await Promise.all(doors.map(isReady))).every(Boolean)) {
    if (Date.now() > deadline) {
      await stop();
      throw new Error(`The services did not become ready.\n${errors.join('\n')}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  const pids = Object.fromEntries(
    Object.entries(children).map(([name, { pid }]) => [name, name === 'ai' ? realPid(pid) : pid]),
  );
  return {
    env,
    errors,
    infra,
    origins: origins.map((origin) => `${origin}/api/v1`),
    metrics: { api: `http://127.0.0.1:${apiMetrics}/metrics`, worker: `http://127.0.0.1:${workerMetrics}/metrics` },
    memory: async () =>
      Object.fromEntries(
        await Promise.all(Object.entries(pids).map(async ([name, pid]) => [name, await memoryOf(pid)])),
      ),
    stop,
  };
}
