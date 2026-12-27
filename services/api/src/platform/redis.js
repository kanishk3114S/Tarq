import { Redis } from 'ioredis';

const COMMAND_TIMEOUT_MS = 2000;
const reconnect = (attempt) => Math.min(attempt * 200, 2000);

/**
 * A connection for request handling. Commands fail within 2 s instead of queueing (PRD 39).
 * @param {string} url
 * @param {import('pino').Logger} logger
 */
export function createRedis(url, logger) {
  const redis = new Redis(url, {
    commandTimeout: COMMAND_TIMEOUT_MS,
    maxRetriesPerRequest: 1,
    enableOfflineQueue: true,
    retryStrategy: reconnect,
  });
  redis.on('error', (error) => logger.error({ event: 'redis.error', err: error }));
  return redis;
}

/**
 * A connection for BullMQ workers and subscribers, whose blocking commands must never time out.
 * @param {string} url
 * @param {import('pino').Logger} logger
 */
export function createBlockingRedis(url, logger) {
  const redis = new Redis(url, { maxRetriesPerRequest: null, retryStrategy: reconnect });
  redis.on('error', (error) => logger.error({ event: 'redis.error', err: error }));
  return redis;
}

/**
 * JOB-07: a queue on a Redis that evicts keys silently loses work, so refuse to start on one.
 * @param {import('ioredis').Redis} redis
 */
export async function assertNoEviction(redis) {
  const info = await redis.info('memory');
  const policy = /maxmemory_policy:(\S+)/.exec(info)?.[1];
  if (policy !== 'noeviction') {
    throw new Error(`Redis maxmemory-policy must be noeviction for queues (JOB-07), found ${policy ?? 'unknown'}.`);
  }
}
