import { createAiClient } from './platform/ai-client.js';
import { connectDatabase, pingDatabase } from './platform/db.js';
import { createEventStream } from './platform/event-stream.js';
import { createQueues } from './platform/queues.js';
import { assertNoEviction, createBlockingRedis, createRedis } from './platform/redis.js';
import { createEmail } from './platform/email.js';
import { createStorage } from './platform/storage.js';
import { createAccounts } from './modules/account/index.js';
import { createDebates } from './modules/debates/index.js';
import { createIdempotency } from './modules/idempotency/service.js';
import { createOutboxRepository } from './modules/outbox/repository.js';
import { createOutbox } from './modules/outbox/service.js';
import { warnAboutMigrations } from './platform/migrations.js';
import { createSkeletonRepository } from './modules/skeleton/repository.js';
import { createSkeletonService } from './modules/skeleton/service.js';

/**
 * Connect the stores and build the services that api and worker share (ARCH-01).
 * @param {{config: ReturnType<typeof import('./platform/config.js').loadConfig>, product: any, logger: import('pino').Logger}} input
 */
export async function createContainer({ config, product, logger }) {
  const cleanups = [];
  const close = async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  };
  try {
    const db = await connectDatabase(config.mongodbUri);
    cleanups.push(() => db.close());
    const redis = createRedis(config.redisUrl, logger);
    cleanups.push(() => redis.disconnect());
    await assertNoEviction(redis);
    const queueRedis = createBlockingRedis(config.redisUrl, logger);
    cleanups.push(() => queueRedis.disconnect());

    const queues = createQueues(queueRedis, product.queues, logger);
    cleanups.push(() => queues.close());
    const events = createEventStream(redis, product.limits.events);
    const outboxRepository = createOutboxRepository(db);
    const outbox = createOutbox({ repository: outboxRepository, queues, logger });
    const idempotency = createIdempotency({ connection: db, hours: product.limits.api.idempotency_hours });
    const ai = createAiClient(config.ai);
    const skeletonRepository = createSkeletonRepository(db);
    const skeleton = createSkeletonService({
      repository: skeletonRepository,
      idempotency,
      outbox,
      events,
      logger,
      ai,
      userRefSecret: config.userRefSecret,
    });

    const email = createEmail(config.email);
    cleanups.push(() => email.close());
    const storage = createStorage(config.storage);
    cleanups.push(() => storage.close());
    const accounts = createAccounts({
      ai,
      db,
      redis,
      queues,
      outbox,
      idempotency,
      email,
      storage,
      config,
      product,
      logger,
    });
    const debates = createDebates({
      db,
      redis,
      ai,
      events,
      outbox,
      idempotency,
      recordings: accounts.services.recordings,
      notifications: accounts.services.notifications,
      users: accounts.userRepository,
      config,
      product,
      logger,
      addEraser: accounts.services.addEraser,
    });

    // Transactions cannot create collections reliably, so make them and their indexes first.
    const models = [
      outboxRepository.model,
      idempotency.model,
      skeletonRepository.model,
      ...accounts.models,
      ...debates.models,
    ];
    for (const model of models) {
      await model.createCollection();
      await model.createIndexes();
    }
    await warnAboutMigrations(db, logger);
    await debates.services.topics.addStarters();

    return {
      db,
      redis,
      queues,
      events,
      outbox,
      skeleton,
      ...accounts.services,
      ...debates.services,
      close,
      onClose: (cleanup) => cleanups.push(cleanup),
      checks: { mongodb: () => pingDatabase(db), redis: () => redis.ping() },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
