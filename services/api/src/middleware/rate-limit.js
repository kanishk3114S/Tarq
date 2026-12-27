import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { AppError } from '../platform/errors.js';
import { bearer } from './auth.js';

const WINDOW_MS = 60_000;

/**
 * General limit from PRD 41.1. Counted per user, so people who share an address do not slow each other down. Anyone
 * without a valid token is counted by address.
 * If the cache is down requests still pass: losing the limiter must not take reading history down with it (PRD 39).
 * @param {{redis: import('ioredis').Redis, perMinute: number, prefix: string,
 *   userOf: (token: string) => Promise<string | null>}} options
 */
export const generalRateLimit = ({ redis, perMinute, prefix, userOf }) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit: perMinute,
    keyGenerator: async (req) => {
      const token = bearer(req);
      const user = token ? await userOf(token) : null;
      return user ? `user:${user}` : `ip:${ipKeyGenerator(req.ip ?? '')}`;
    },
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    passOnStoreError: true,
    store: new RedisStore({ prefix, sendCommand: (command, ...args) => redis.call(command, ...args) }),
    handler: (_req, _res, next) =>
      next(new AppError('RATE_LIMITED', 'Too many requests. Wait a minute and try again.', { retryable: true })),
  });
