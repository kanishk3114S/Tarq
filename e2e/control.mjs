/**
 * What a browser test cannot wait for: five minutes until a code runs out, or an hour until this computer may ask for
 * more codes. Only part of the test stack. It changes stored state and never the rules themselves.
 */
import { createServer } from 'node:http';
import { Redis } from 'ioredis';
import { setRole } from '../services/api/src/commands/set-role.js';
import { connectDatabase } from '../services/api/src/platform/db.js';
import { hmac } from '../services/api/src/platform/crypto.js';

/** @param {{port: number, redisUrl: string, cacheUrl: string, pepper: string, mongodbUri: string}} options */
export async function startControl({ port, redisUrl, cacheUrl, pepper, mongodbUri }) {
  const redis = new Redis(redisUrl);
  const cache = new Redis(cacheUrl);
  const db = await connectDatabase(mongodbUri);
  const remove = async (pattern, store = redis) => {
    const keys = await store.keys(pattern);
    if (keys.length) await store.del(keys);
  };
  const actions = {
    /** The newest code to this address has run out, and a new one may be asked for. */
    '/expire-codes': (email) => remove(`otp:*:${hmac(pepper, 'subject', email)}`),
    /** This computer sent nothing yet. Every test comes from the same address, and people do not. */
    '/forget-address': async () => {
      await remove('otp:ip:*');
      await remove('rate:general:ip:*', cache);
    },
    /** Somebody is an editor now, as `npm run role` would make them. */
    '/make-editor': (email) => setRole(db, email, 'content_editor'),
    /** The newest debate of this person runs. No mode is open yet, so nobody can start one from the screen. */
    '/run-debate': async (email) => {
      const user = await db.collection('users').findOne({ email });
      const newest = await db.collection('debates').findOne({ user_id: user._id }, { sort: { created_at: -1 } });
      await db
        .collection('debates')
        .updateOne({ _id: newest._id }, { $set: { status: 'active', started_at: new Date() }, $inc: { version: 1 } });
    },
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const action = req.method === 'POST' && actions[url.pathname];
    if (action) await action(url.searchParams.get('email'));
    res.writeHead(action ? 204 : 404).end();
  });
  await new Promise((done) => server.listen(port, '127.0.0.1', () => done(undefined)));
  return {
    async stop() {
      server.close();
      redis.disconnect();
      cache.disconnect();
      await db.close();
    },
  };
}
