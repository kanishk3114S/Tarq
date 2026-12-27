import { createHash } from 'node:crypto';

/**
 * A Lua script that Redis runs as one step. It is sent once and then called by its hash.
 * @param {string} source
 * @returns {(redis: import('ioredis').Redis, keys: string[], args?: (string | number)[]) => Promise<any>}
 */
export function redisScript(source) {
  const hash = createHash('sha1').update(source).digest('hex');
  return async (redis, keys, args = []) => {
    try {
      return await redis.evalsha(hash, keys.length, ...keys, ...args);
    } catch (error) {
      if (!String(error?.message).startsWith('NOSCRIPT')) throw error;
      return redis.eval(source, keys.length, ...keys, ...args);
    }
  };
}
