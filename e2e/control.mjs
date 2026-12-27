/**
 * What a browser test cannot wait for: five minutes until a code runs out, or an hour until this computer may ask for
 * more codes. Only part of the test stack. It changes stored state and never the rules themselves.
 */
import { createServer } from 'node:http';
import { Redis } from 'ioredis';
import { hmac } from '../services/api/src/platform/crypto.js';

/** @param {{port: number, redisUrl: string, cacheUrl: string, pepper: string}} options */
export async function startControl({ port, redisUrl, cacheUrl, pepper }) {
  const redis = new Redis(redisUrl);
  const cache = new Redis(cacheUrl);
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
    },
  };
}
