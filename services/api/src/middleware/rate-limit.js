import { rateLimit } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { AppError } from '../platform/errors.js';

const WINDOW_MS = 60_000;

/**
 * General limit from PRD 41.1. Counted per address until users exist in Phase 2.
 * If the cache is down requests still pass: losing the limiter must not take reading history down with it (PRD 39).
 * @param {{redis: import('ioredis').Redis, perMinute: number, prefix: string}} options
 */
export const generalRateLimit = ({ redis, perMinute, prefix }) =>
  rateLimit({
    windowMs: WINDOW_MS,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    passOnStoreError: true,
    store: new RedisStore({ prefix, sendCommand: (command, ...args) => redis.call(command, ...args) }),
    handler: (_req, _res, next) =>
      next(new AppError('RATE_LIMITED', 'Too many requests. Wait a minute and try again.', { retryable: true })),
  });
