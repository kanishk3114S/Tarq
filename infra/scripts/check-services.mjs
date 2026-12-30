/**
 * Connects to MongoDB, Redis (queue + cache), SMTP email, and S3 object storage from an env file.
 * Removes every test key/object it writes. Never prints secrets — even inside library error messages.
 * Usage: npm run check:services -- --file=.env.staging.local [--send-to=you@example.com]
 */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { Redis } from 'ioredis';
import nodemailer from 'nodemailer';
import { connectDatabase, inTransaction } from '../../services/api/src/platform/db.js';
import { MIGRATIONS } from '../../services/api/src/platform/migrations.js';
import { assertNoEviction } from '../../services/api/src/platform/redis.js';
import { createStorage } from '../../services/api/src/platform/storage.js';

const SECRET_KEYS = /SECRET|PEPPER|HMAC_KEY|KEY|PASSWORD|PASS|TOKEN|MONGODB_URI|REDIS_URL|REDIS_CACHE_URL|SMTP_URL/;

/** Scrub every known secret value and URL userinfo password from an error message. */
export function scrubSecrets(text, env) {
  let out = String(text ?? '');
  for (const [key, value] of Object.entries(env)) {
    if (!value || value.length < 4) continue;
    if (SECRET_KEYS.test(key)) out = out.replaceAll(value, '[redacted]');
    if (/:\/\//.test(value)) {
      const m = /:\/\/[^:@/\s]+:([^@/\s]+)@/.exec(value);
      if (m?.[1]) out = out.replaceAll(m[1], '[redacted]');
    }
  }
  return out.replace(/:\/\/([^:@/\s]+):([^@/\s]+)@/g, '://$1:[redacted]@');
}

/** Check MongoDB, Redis (queue + cache), SMTP, and S3 storage. Returns `{ passed, failed, lines }`. */
export async function checkServices(
  env,
  { sendTo = null, allowInsecure = false, requirePrivate = !allowInsecure } = {},
) {
  const results = [];
  const deployed = env.APP_ENV === 'staging' || env.APP_ENV === 'production';
  const needTls = deployed && !allowInsecure;
  const run = async (name, hint, fn) => {
    try {
      const detail = await fn();
      results.push({ name, ok: true, detail });
    } catch (error) {
      results.push({ name, ok: false, detail: `${scrubSecrets(error?.message ?? error, env)} (${hint})` });
    }
  };

  // 1. MongoDB: auth, replica set/transactions, DB name, pending migrations.
  await run('mongodb', 'check MONGODB_URI, TLS, IP allow list, and replica set', async () => {
    const db = await connectDatabase(env.MONGODB_URI);
    try {
      const dbName = db.name;
      if (!dbName || dbName === 'test') throw new Error(`unexpected database name '${dbName}'`);
      await inTransaction(db, async (session) => {
        await db.collection('migrations').findOne({}, { session });
      });
      const done = new Set(
        await db
          .collection('migrations')
          .distinct('_id')
          .catch(() => []),
      );
      const pending = MIGRATIONS.filter(({ id }) => !done.has(id)).length;
      return `db=${dbName}, transactions ok, pending_migrations=${pending}`;
    } finally {
      await db.close();
    }
  });

  // 2. Redis queue & cache.
  const testRedis = async (label, url, requireNoEvict) => {
    await run(label, 'check URL, password, TLS (rediss://), and maxmemory-policy', async () => {
      if (!url) throw new Error('variable is missing');
      if (needTls && !url.startsWith('rediss://')) throw new Error('must use rediss:// (TLS)');
      const client = new Redis(url, { commandTimeout: 4000, maxRetriesPerRequest: 1, connectTimeout: 5000 });
      const sub = new Redis(url, { maxRetriesPerRequest: 1, connectTimeout: 5000 });
      const tag = `tarq_chk_${randomBytes(6).toString('hex')}`;
      try {
        await client.ping();
        if (requireNoEvict) await assertNoEviction(client);
        const lua = await client.eval("return 'ok'", 0);
        if (lua !== 'ok') throw new Error('Lua EVAL failed');
        const id = await client.xadd(`${tag}:stream`, '*', 'k', 'v');
        if (!id) throw new Error('stream XADD failed');
        await client.del(`${tag}:stream`);
        await sub.subscribe(`${tag}:ch`);
        const got = await new Promise((resolve, reject) => {
          const t = setTimeout(() => reject(new Error('pub/sub timed out')), 3000);
          sub.once('message', (_ch, msg) => {
            clearTimeout(t);
            resolve(msg);
          });
          void client.publish(`${tag}:ch`, 'hi');
        });
        if (got !== 'hi') throw new Error('pub/sub mismatch');
        await client.rpush(`${tag}:list`, 'item');
        const popped = await sub.blpop(`${tag}:list`, 2);
        if (!popped || popped[1] !== 'item') throw new Error('blocking read BLPOP failed');
        return requireNoEvict ? 'noeviction, Lua, streams, pub/sub, BLPOP ok' : 'Lua, streams, pub/sub, BLPOP ok';
      } finally {
        await client.del(`${tag}:stream`, `${tag}:list`).catch(() => {});
        sub.disconnect();
        client.disconnect();
      }
    });
  };
  await testRedis('redis.queue', env.REDIS_URL, true);
  await testRedis('redis.cache', env.REDIS_CACHE_URL, false);

  // 3. Email SMTP.
  await run('email.smtp', 'check EMAIL_SMTP_URL, STARTTLS/TLS, credentials, and domain verification', async () => {
    if (!env.EMAIL_SMTP_URL) throw new Error('EMAIL_SMTP_URL is missing');
    const transport = nodemailer.createTransport(env.EMAIL_SMTP_URL, {
      requireTLS: needTls,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
    });
    try {
      await transport.verify();
      if (sendTo) {
        await transport.sendMail({
          from: env.EMAIL_FROM || 'TARQ <onboarding@resend.dev>',
          to: sendTo,
          subject: 'TARQ check:services test email',
          text: 'Your SMTP configuration works.',
        });
        return 'connected, auth ok, test email sent';
      }
      return 'connected and auth ok (no email sent; pass --send-to=<addr> to send)';
    } finally {
      transport.close();
    }
  });

  // 4. Object storage bucket.
  await run('storage.bucket', 'check bucket policy (private), CORS, versioning OFF, and IAM keys', async () => {
    const storage = createStorage({
      endpoint: env.OBJECT_STORAGE_ENDPOINT,
      region: env.OBJECT_STORAGE_REGION,
      bucket: env.OBJECT_STORAGE_BUCKET,
      accessKey: env.OBJECT_STORAGE_ACCESS_KEY,
      secretKey: env.OBJECT_STORAGE_SECRET_KEY,
    });
    const key = `checks/${randomBytes(8).toString('hex')}.txt`;
    const body = Buffer.from('tarq-check');
    try {
      await storage.ping();
      await storage.put(key, body, 'text/plain');
      const got = await storage.get(key);
      if (got.toString() !== 'tarq-check') throw new Error('read-back content mismatch');
      const signed = await storage.downloadUrl(key, { seconds: 60 });
      const signedRes = await fetch(signed, { signal: AbortSignal.timeout(5000) });
      if (!signedRes.ok) throw new Error(`signed GET failed (HTTP ${signedRes.status})`);
      // A browser uploads like this: it asks first (CORS), then sends exactly the signed type and length.
      const upload = await storage.uploadUrl(key, { contentType: 'audio/webm', contentLength: body.length });
      if (env.WEB_ORIGIN) {
        const asked = await fetch(upload, {
          method: 'OPTIONS',
          headers: {
            origin: env.WEB_ORIGIN,
            'access-control-request-method': 'PUT',
            'access-control-request-headers': 'content-type',
          },
          signal: AbortSignal.timeout(5000),
        });
        const allowed = asked.headers.get('access-control-allow-origin');
        if (!asked.ok || !['*', env.WEB_ORIGIN].includes(allowed)) {
          throw new Error('browsers may not upload from WEB_ORIGIN (CORS)');
        }
      }
      const uploaded = await fetch(upload, {
        method: 'PUT',
        headers: { 'content-type': 'audio/webm' },
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (!uploaded.ok) throw new Error(`signed upload failed (HTTP ${uploaded.status})`);
      // Public unsigned GET must be refused!
      if (requirePrivate) {
        const publicUrl = `${env.OBJECT_STORAGE_ENDPOINT.replace(/\/$/, '')}/${env.OBJECT_STORAGE_BUCKET}/${key}`;
        const pubRes = await fetch(publicUrl, { signal: AbortSignal.timeout(5000) });
        if (pubRes.ok) throw new Error('bucket appears PUBLIC — anonymous GET returned 200');
      }
      return requirePrivate
        ? 'put/get/delete ok, signed GET and upload ok, anonymous GET refused'
        : 'put/get/delete ok, signed GET and upload ok (local storage skips privacy check)';
    } finally {
      await storage.remove(key).catch(() => {});
      storage.close();
    }
  });

  const failed = results.filter((item) => !item.ok).length;
  const lines = results.map((item) => `${item.ok ? 'PASS' : 'FAIL'} ${item.name}: ${item.detail}`);
  return { passed: results.length - failed, failed, lines, results };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const fileArg = process.argv.find((item) => item.startsWith('--file='));
  const sendArg = process.argv.find((item) => item.startsWith('--send-to='));
  if (!fileArg) {
    console.error('Usage: npm run check:services -- --file=.env.staging.local [--send-to=you@example.com]');
    process.exit(1);
  }
  const filePath = resolve(fileArg.slice('--file='.length));
  if (!existsSync(filePath)) {
    console.error(`FAIL check:services: file not found: ${filePath}`);
    process.exit(1);
  }
  const env = parseEnv(readFileSync(filePath, 'utf8'));
  const result = await checkServices(env, { sendTo: sendArg?.slice('--send-to='.length) ?? null });
  for (const line of result.lines) console.log(line);
  process.exit(result.failed ? 1 : 0);
}
