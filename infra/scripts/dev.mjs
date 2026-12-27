/**
 * `npm run dev`: everything on this computer, without Docker and without any provider key.
 * MongoDB and Redis are real servers. If their ports are already in use, the ones running there are used instead.
 * Email is caught here and never sent. All of it lives only as long as this command.
 */
import { existsSync } from 'node:fs';
import { connect } from 'node:net';
import concurrently from 'concurrently';
import { pythonPath, readEnvFile, root, serviceEnv } from './env.mjs';
import { startMongo, startRedis } from './local-infra.mjs';
import { startMail } from './local-mail.mjs';
import { startStorage } from './local-storage.mjs';

const env = readEnvFile();
if (!env || !existsSync(pythonPath)) {
  console.error('Not set up yet. Run: npm run setup');
  process.exit(1);
}
const isOpen = (port) =>
  new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1' });
    socket.once('connect', () => done(true)).once('error', () => done(false));
    socket.once('connect', () => socket.destroy());
  });

const mongoPort = Number(/:(\d+)\//.exec(env.MONGODB_URI)?.[1] ?? 27017);
const redisPort = Number(new URL(env.REDIS_URL).port || 6379);
const smtpPort = Number(new URL(env.EMAIL_SMTP_URL).port || 1025);
const storagePort = Number(new URL(env.OBJECT_STORAGE_ENDPOINT).port || 8333);
const MAIL_PAGE_PORT = 8025;
console.log('Starting MongoDB and Redis. The first run downloads them, which can take some minutes.');
const stores = await Promise.all([
  (await isOpen(mongoPort)) ? console.log(`Using MongoDB on port ${mongoPort}.`) : startMongo(mongoPort),
  (await isOpen(redisPort)) ? console.log(`Using Redis on port ${redisPort}.`) : startRedis(redisPort),
  (await isOpen(smtpPort))
    ? console.log(`Using the mail server on port ${smtpPort}.`)
    : startMail({ smtpPort, httpPort: MAIL_PAGE_PORT }),
  (await isOpen(storagePort))
    ? console.log(`Using storage on port ${storagePort}.`)
    : startStorage({ port: storagePort }),
]);

const { result } = concurrently(
  [
    { name: 'ai', command: `"${pythonPath}" -m app.main`, cwd: `${root}services/ai`, env: serviceEnv('ai', env) },
    {
      name: 'api',
      command: 'node --watch-path=src src/server.js',
      cwd: `${root}services/api`,
      env: serviceEnv('node', env),
    },
    {
      name: 'worker',
      command: 'node --watch-path=src src/worker.js',
      cwd: `${root}services/api`,
      env: serviceEnv('node', env),
    },
    { name: 'web', command: 'npx vite', cwd: `${root}apps/web`, env: serviceEnv('web', env) },
  ],
  { prefix: 'name', killOthersOn: ['failure'], restartTries: 0 },
);
console.log(
  `Open ${env.WEB_ORIGIN} when all four are up. Emails land on http://127.0.0.1:${MAIL_PAGE_PORT}. Stop with Ctrl+C.`,
);
const failed = await result.then(
  () => false,
  () => true,
);
await Promise.all(stores.filter(Boolean).map((store) => store.stop()));
process.exit(failed ? 1 : 0);
