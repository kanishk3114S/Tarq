import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { connect, createServer as createTcpServer } from 'node:net';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { afterAll, describe, expect, inject, test } from 'vitest';
import { createEnvFile } from '../../../infra/scripts/env-new.mjs';
import { inspectEnvFile } from '../../../infra/scripts/check-env.mjs';
import { checkServices, scrubSecrets } from '../../../infra/scripts/check-services.mjs';
import { startMail } from '../../../infra/scripts/local-mail.mjs';
import { startStorage } from '../../../infra/scripts/local-storage.mjs';

const temps = [];
const makeTemp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'tarq-env-tools-'));
  temps.push(dir);
  return dir;
};

afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/**
 * The Redis of all test files, seen through a line that says it throws keys away. Changing the real setting, even for a
 * moment, stops every worker that another file starts just then. The two words have the same length, as the protocol needs.
 */
async function startEvictingRedis(url) {
  const { hostname, port } = new URL(url);
  const sockets = new Set();
  const server = createTcpServer((client) => {
    const redis = connect(Number(port), hostname);
    for (const socket of [client, redis]) {
      sockets.add(socket);
      socket.on('error', () => {});
    }
    client.pipe(redis);
    redis.on('data', (data) =>
      client.write(Buffer.from(data.toString('latin1').replace('policy:noeviction', 'policy:evicts-any'), 'latin1')),
    );
    redis.on('close', () => client.destroy());
    client.on('close', () => redis.destroy());
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return {
    url: `redis://127.0.0.1:${server.address().port}/27`,
    async stop() {
      for (const socket of sockets) socket.destroy();
      await new Promise((done) => server.close(done));
    },
  };
}

describe('env:new', () => {
  test('creates ignored staging env file with distinct secrets, shared HMAC, and refuses overwrite', () => {
    const dir = makeTemp();
    const created = createEnvFile({ target: 'staging', cwd: dir, checkIgnore: () => true });
    const env = parseEnv(readFileSync(created.filePath, 'utf8'));
    expect(env.APP_ENV).toBe('staging');
    expect(env.NODE_ENV).toBe('production');
    expect(env.HMAC_KEY).toBe(env.AI_SERVICE_HMAC_KEY);
    expect(env.JWT_ACCESS_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.JWT_ACCESS_SECRET).not.toBe(env.OTP_PEPPER);
    expect(env.MONGODB_URI).toBe('');
    // The Groq file is refused at start without this.
    expect(env.PROVIDER_CONFIG_PATH).toBe('config/providers.groq.json');
    expect(env.ALLOW_LIVE_PROVIDERS).toBe('true');

    expect(() => createEnvFile({ target: 'staging', cwd: dir, checkIgnore: () => true })).toThrow(/already exists/);
    expect(() => createEnvFile({ target: 'production', cwd: dir, checkIgnore: () => false })).toThrow(
      /does not ignore/,
    );
  });
});

describe('commands with --file', () => {
  const script = fileURLToPath(new URL('../../../infra/scripts/command.mjs', import.meta.url));
  const run = (...args) => {
    try {
      return execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: 'pipe' });
    } catch (error) {
      return `${error.stdout}${error.stderr}`;
    }
  };

  test('migrate works on the database in the file, not on the one of this computer (DATA-01)', () => {
    const dir = makeTemp();
    const { filePath } = createEnvFile({ target: 'staging', cwd: dir, checkIgnore: () => true });
    const mongo = new URL(inject('stores').mongodbUri);
    mongo.pathname = `/tarq_command_${process.pid}`;
    const values = {
      APP_ENV: 'local',
      WEB_ORIGIN: 'https://tarq.test',
      API_ORIGIN: 'https://tarq.test',
      MONGODB_URI: mongo.href,
      REDIS_URL: 'redis://127.0.0.1:1',
      REDIS_CACHE_URL: 'redis://127.0.0.1:1',
      EMAIL_SMTP_URL: 'smtp://127.0.0.1:1',
      EMAIL_FROM: 'TARQ <hello@tarq.test>',
      OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:1',
      OBJECT_STORAGE_BUCKET: 'tarq',
      OBJECT_STORAGE_ACCESS_KEY: 'a',
      OBJECT_STORAGE_SECRET_KEY: 'b',
    };
    const text = readFileSync(filePath, 'utf8').replace(/^([A-Z_]+)=.*$/gm, (line, name) =>
      name in values ? `${name}=${values[name]}` : line,
    );
    writeFileSync(filePath, text);

    // That database is new and empty, so everything is still to do. Nothing is written.
    expect(run('migrate', '--dry-run', '--allow-local', `--file=${filePath}`)).toMatch(/^Pending \(dry run\): \S/);
    expect(run('migrate', '--dry-run', `--file=${filePath}`)).toMatch(/^Refused/);
    expect(run('migrate', `--file=${join(dir, 'missing')}`)).toMatch(/There is no file/);
  });
});

describe('check:env', () => {
  test('catches common beginner mistakes without printing any secret value', () => {
    const dir = makeTemp();
    const file = join(dir, '.env.production.local');
    const secret = 'SuperSecretLeakCheckValue1234567890';
    writeFileSync(
      file,
      [
        'NODE_ENV=production',
        'APP_ENV=production',
        'VITE_APP_ENV=production',
        'PORT=8080',
        'LOG_LEVEL=info',
        'RELEASE=abc123',
        'WEB_ORIGIN="https://app.tarq.test/"',
        'API_ORIGIN=http://api.tarq.test',
        'VITE_API_BASE_URL=https://api.tarq.test/api/v1',
        'MONGODB_URI=mongodb+srv://user:pa#ss@cluster.example/',
        'CHECKPOINT_MONGODB_URI=mongodb+srv://user:ok@cluster.example/',
        'REDIS_URL=redis://cache.tarq.test:6379',
        'REDIS_CACHE_URL=rediss://cache.tarq.test:6380',
        `JWT_ACCESS_SECRET=${secret}`,
        `OTP_PEPPER=${secret}`,
        'USER_REF_SECRET=CHANGE_ME_0123456789abcdef0123456789',
        'MEDIA_TOKEN_SECRET=4b8d2f6a0c4e8a2c6e0b4d8f2a6c0e4b8d2f6a0c4e8a2c6e',
        'JOB_PAYLOAD_KEY=7c1e5a9d3f7b1d5f9a3c7e1b5d9f3a7c1e5a9d3f7b1d5f9a',
        'AI_SERVICE_HMAC_KEY=2a6c0e4b8d2f6a0c4e8a2c6e0b4d8f2a6c0e4b8d2f6a0c4e',
        'HMAC_KEY=5d9f3a7c1e5a9d3f7b1d5f9a3c7e1b5d9f3a7c1e5a9d3f7b',
        'EMAIL_PROVIDER=smtp',
        'EMAIL_SMTP_URL=smtps://u:p@smtp.resend.com:465',
        'EMAIL_FROM=TARQ <onboarding@resend.dev>',
        'OBJECT_STORAGE_ENDPOINT=https://s3.ap-south-1.amazonaws.com',
        'STORAGE_ORIGIN=https://s3.ap-south-1.amazonaws.com',
        'OBJECT_STORAGE_REGION=ap-south-1',
        'OBJECT_STORAGE_BUCKET=tarq-prod',
        'OBJECT_STORAGE_ACCESS_KEY=ak',
        'OBJECT_STORAGE_SECRET_KEY=sk',
        'PROVIDER_CONFIG_PATH=config/providers.groq.json',
        'LANGSMITH_TRACING=true',
        'OPEN_MODES=solo',
      ].join('\n'),
    );
    const problems = inspectEnvFile(file).join('\n');
    expect(problems).toMatch(/quotes/);
    expect(problems).toMatch(/trailing slash/);
    expect(problems).toMatch(/must use https/);
    expect(problems).toMatch(/percent-encoded/);
    expect(problems).toMatch(/missing a database name/);
    expect(problems).toMatch(/rediss:\/\//);
    expect(problems).toMatch(/must not reuse/);
    expect(problems).toMatch(/placeholder/);
    expect(problems).toMatch(/HMAC_KEY and AI_SERVICE_HMAC_KEY must match/);
    expect(problems).toMatch(/LANGSMITH_TRACING/);
    expect(problems).toMatch(/OPEN_MODES/);
    expect(problems).not.toContain(secret);
    expect(problems).not.toContain('pa#ss');
    expect(problems).not.toMatch(/EMAIL_FROM.*placeholder/);
  });
});

describe('check:services', () => {
  test('scrubs secrets and URL passwords from library errors', () => {
    const pw = ['Top', 'Secret', 'Pass!'].join('');
    const uri = `mongodb+srv://u:${pw}@db.example/tarq`;
    const key = ['my', 'key', '1234'].join('');
    const out = scrubSecrets(`auth failed for ${uri} using ${key}`, {
      MONGODB_URI: uri,
      API_KEY: key,
    });
    expect(out).not.toContain(pw);
    expect(out).not.toContain(key);
    expect(out).toContain('[redacted]');
  });

  test('passes against local services and fails on wrong password, evicting Redis, public bucket, and dead mail', async () => {
    const mail = await startMail();
    const storage = await startStorage();
    const stores = inject('stores');
    const mongoUri = new URL(stores.mongodbUri);
    mongoUri.pathname = '/tarq_check_svc';
    const redisUrl = `${stores.redisUrl}/27`;

    const goodEnv = {
      APP_ENV: 'local',
      WEB_ORIGIN: 'http://localhost:5173',
      MONGODB_URI: mongoUri.href,
      REDIS_URL: redisUrl,
      REDIS_CACHE_URL: redisUrl,
      EMAIL_SMTP_URL: mail.smtpUrl,
      EMAIL_FROM: 'TARQ <hello@tarq.test>',
      OBJECT_STORAGE_ENDPOINT: storage.url,
      OBJECT_STORAGE_REGION: 'us-east-1',
      OBJECT_STORAGE_BUCKET: 'tarq-local',
      OBJECT_STORAGE_ACCESS_KEY: 'local-access',
      OBJECT_STORAGE_SECRET_KEY: 'local-secret',
    };

    const pubBucket = createServer((_req, res) => res.writeHead(200).end('tarq-check'));
    await new Promise((r) => pubBucket.listen(0, '127.0.0.1', r));
    const pubUrl = `http://127.0.0.1:${pubBucket.address().port}`;
    // Works in every way, and also hands the file to anybody who asks.
    const openStorage = createServer((req, res) => {
      const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'PUT' };
      req.resume();
      res.writeHead(200, cors).end('tarq-check');
    });
    await new Promise((r) => openStorage.listen(0, '127.0.0.1', r));
    const evicting = await startEvictingRedis(stores.redisUrl);

    try {
      const ok = await checkServices(goodEnv, { allowInsecure: true });
      expect(ok.lines.filter((line) => line.startsWith('FAIL'))).toEqual([]);
      expect(ok.failed).toBe(0);

      // A bucket somebody made public.
      const open = await checkServices(
        { ...goodEnv, OBJECT_STORAGE_ENDPOINT: `http://127.0.0.1:${openStorage.address().port}` },
        { allowInsecure: true, requirePrivate: true },
      );
      expect(open.lines.join('\n')).toMatch(/FAIL storage\.bucket:.*PUBLIC/);

      // Evicting Redis fails cleanly.
      const evict = await checkServices({ ...goodEnv, REDIS_URL: evicting.url }, { allowInsecure: true });
      expect(evict.lines.join('\n')).toMatch(/FAIL redis\.queue:.*noeviction.*evicts-any/);
      expect(evict.failed).toBe(1);

      // Public bucket & dead mail server & secret-bearing bad Mongo URL fail cleanly without leaking password.
      const fakePw = ['Leak', 'Never', '123'].join('');
      const broken = await checkServices(
        {
          ...goodEnv,
          MONGODB_URI: `mongodb://user:${fakePw}@127.0.0.1:1/tarq?serverSelectionTimeoutMS=500`,
          EMAIL_SMTP_URL: 'smtp://127.0.0.1:1',
          OBJECT_STORAGE_ENDPOINT: pubUrl,
        },
        { allowInsecure: true, requirePrivate: true },
      );
      const text = broken.lines.join('\n');
      expect(text).toMatch(/FAIL mongodb:/);
      expect(text).toMatch(/FAIL email\.smtp:/);
      expect(text).toMatch(/FAIL storage\.bucket:/);
      expect(text).not.toContain(fakePw);
    } finally {
      await evicting.stop();
      openStorage.closeAllConnections();
      await new Promise((r) => openStorage.close(r));
      pubBucket.closeAllConnections();
      await new Promise((r) => pubBucket.close(r));
      await mail.stop();
      await storage.stop();
    }
  }, 30_000);
});
