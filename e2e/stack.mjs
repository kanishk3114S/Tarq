/**
 * The whole product for browser tests: real MongoDB, Redis, Python, api, worker, and the built web app behind the same
 * security headers as production. Uses its own ports and secrets, so it can run next to `npm run dev`.
 */
import { execSync, spawn } from 'node:child_process';
import { openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { fillSecrets, pythonPath, root, serviceEnv } from '../infra/scripts/env.mjs';
import { startLocalInfra } from '../infra/scripts/local-infra.mjs';
import { startMail } from '../infra/scripts/local-mail.mjs';
import { startStorage } from '../infra/scripts/local-storage.mjs';
import { createWebServer } from '../infra/web-server/server.mjs';
import { startControl } from './control.mjs';
import { API_PORT, AI_PORT, CONTROL_PORT, MAIL_PORT, PID_FILE, STORAGE_PORT, WEB_PORT } from './ports.mjs';

const api = `http://localhost:${API_PORT}`;
const web = `http://localhost:${WEB_PORT}`;
const [infra, mail, storage] = await Promise.all([
  process.env.TEST_MONGODB_URI
    ? { mongodbUri: process.env.TEST_MONGODB_URI, redisUrl: process.env.TEST_REDIS_URL, stop: async () => {} }
    : startLocalInfra(),
  startMail({ httpPort: MAIL_PORT }),
  startStorage({ port: STORAGE_PORT }),
  execSync('npm run --silent build -w @tarq/web', {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, OUT_DIR: 'dist-e2e', VITE_APP_ENV: 'ci', VITE_API_BASE_URL: `${api}/api/v1` },
  }),
]);
const database = new URL(infra.mongodbUri);
database.pathname = `/e2e_${process.pid}`;
const checkpoints = new URL(infra.mongodbUri);
checkpoints.pathname = `/e2e_${process.pid}_checkpoints`;
const env = {
  ...parseEnv(await fillSecrets(readFileSync(`${root}.env.example`, 'utf8'))),
  APP_ENV: 'ci',
  PORT: String(API_PORT),
  AI_PORT: String(AI_PORT),
  WEB_ORIGIN: web,
  API_ORIGIN: api,
  AI_SERVICE_URL: `http://127.0.0.1:${AI_PORT}`,
  MONGODB_URI: database.href,
  REDIS_URL: `${infra.redisUrl}/7`,
  REDIS_CACHE_URL: `${infra.redisUrl}/8`,
  EMAIL_SMTP_URL: mail.smtpUrl,
  OBJECT_STORAGE_ENDPOINT: storage.url,
  // Closed for everybody in config/limits.json. Open here, because this is where they are tried.
  OPEN_MODES: 'solo,duo,group',
  CHECKPOINT_MONGODB_URI: checkpoints.href,
};

// Service logs, for when a test fails.
const log = openSync(new URL('./stack.log', import.meta.url), 'w');
let stopping = false;
let server = null;
const control = await startControl({
  port: CONTROL_PORT,
  redisUrl: env.REDIS_URL,
  cacheUrl: env.REDIS_CACHE_URL,
  pepper: env.OTP_PEPPER,
  secret: env.JOB_PAYLOAD_KEY,
  mongodbUri: env.MONGODB_URI,
  checkpointUri: env.CHECKPOINT_MONGODB_URI,
  storage,
});
const children = new Map();
const start = (name, command, args, options, restart = false) => {
  const child = spawn(command, args, { stdio: ['ignore', log, 'inherit'], ...options });
  children.set(name, child);
  child.once('exit', (code) => {
    if (stopping) return;
    if (!restart) {
      console.error(`${name} stopped with ${code}`);
      void stop(1);
      return;
    }
    // What a host does with a crashed worker: start another one.
    start(name, command, args, options, restart);
  });
  writeFileSync(PID_FILE, JSON.stringify(Object.fromEntries(Array.from(children, ([key, { pid }]) => [key, pid]))));
};
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  children.forEach((child) => child.kill());
  server?.close();
  rmSync(PID_FILE, { force: true });
  await Promise.all([infra.stop(), mail.stop(), storage.stop(), control.stop()]);
  process.exit(code);
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => void stop());

start('ai', pythonPath, ['-m', 'app.main'], { cwd: `${root}services/ai`, env: serviceEnv('ai', env) });
start('api', process.execPath, ['src/server.js'], { cwd: `${root}services/api`, env: serviceEnv('node', env) });
start(
  'worker',
  process.execPath,
  ['src/worker.js'],
  { cwd: `${root}services/api`, env: serviceEnv('node', env) },
  true,
);

const ready = (url) =>
  fetch(url).then(
    ({ ok }) => ok,
    () => false,
  );
const deadline = Date.now() + 30_000;
while (!((await ready(`${api}/api/v1/health/ready`)) && (await ready(`${env.AI_SERVICE_URL}/health/live`)))) {
  if (Date.now() > deadline) {
    console.error('The services did not become ready');
    await stop(1);
  }
  await new Promise((resolve) => setTimeout(resolve, 250));
}
server = await createWebServer({
  root: `${root}apps/web/dist-e2e`,
  apiOrigin: api,
  storageOrigin: storage.url,
  devPages: true,
});
// Listening last: Playwright waits for this port.
server.listen(WEB_PORT, '127.0.0.1', () => console.log(`Test stack is ready on ${web}`));
