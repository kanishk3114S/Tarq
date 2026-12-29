import { fileURLToPath } from 'node:url';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { RedisMemoryServer } from 'redis-memory-server';
import { MONGODB_VERSION } from './versions.mjs';

const cache = (name) => fileURLToPath(new URL(`../../node_modules/.cache/${name}`, import.meta.url));

/** Real MongoDB as a one-member replica set, so transactions work. @param {number} [port] */
export const startMongo = (port) =>
  MongoMemoryReplSet.create({
    replSet: { name: 'rs0', count: 1, storageEngine: 'wiredTiger' },
    instanceOpts: port ? [{ port }] : [],
    binary: { version: MONGODB_VERSION, downloadDir: cache('mongodb') },
  });

/** Real Redis (Memurai on Windows) with the eviction policy queues need (JOB-07). @param {number} [port] */
export async function startRedis(port) {
  const server = new RedisMemoryServer({
    instance: { port, args: ['--maxmemory-policy', 'noeviction', '--databases', '32'] },
    binary: { downloadDir: cache('redis') },
    autoStart: false,
  });
  await server.start();
  return server;
}

/**
 * Start both stores without Docker.
 * @param {{mongoPort?: number, redisPort?: number}} [ports]
 */
export async function startLocalInfra({ mongoPort, redisPort } = {}) {
  const [mongo, redis] = await Promise.all([startMongo(mongoPort), startRedis(redisPort)]);
  return {
    mongodbUri: mongo.getUri('tarq'),
    redisUrl: `redis://${await redis.getHost()}:${await redis.getPort()}`,
    redis,
    stop: () => Promise.all([mongo.stop(), redis.stop()]),
  };
}
