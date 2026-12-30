import { createAiClient } from './platform/ai-client.js';
import { connectDatabase, pingDatabase } from './platform/db.js';
import { createEventStream } from './platform/event-stream.js';
import { createQueues } from './platform/queues.js';
import { assertNoEviction, createBlockingRedis, createRedis } from './platform/redis.js';
import { createEmail } from './platform/email.js';
import { createMetrics } from './platform/metrics.js';
import { createStorage } from './platform/storage.js';
import { createGauges } from './modules/alerts/gauges.js';
import { createAlerts } from './modules/alerts/service.js';
import { createSignals } from './modules/alerts/signals.js';
import { createAccounts } from './modules/account/index.js';
import { createAdminUsers } from './modules/admin/users.js';
import { createJobs } from './modules/admin/jobs.js';
import { createReviews } from './modules/admin/reviews.js';
import { createDebates } from './modules/debates/index.js';
import { createAuditRepository } from './modules/audit/repository.js';
import { createSpend } from './modules/spend/service.js';
import { createSwitches, guardedAi } from './modules/switches/service.js';
import { createUsage } from './modules/usage/repository.js';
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
    const metrics = createMetrics();
    const signals = createSignals({ redis, logger });
    cleanups.push(() => signals.stop());
    const queueRedis = createBlockingRedis(config.redisUrl, logger);
    cleanups.push(() => queueRedis.disconnect());

    const queues = createQueues(queueRedis, product.queues, logger);
    cleanups.push(() => queues.close());
    const events = createEventStream(redis, product.limits.events);
    const outboxRepository = createOutboxRepository(db);
    const outbox = createOutbox({ repository: outboxRepository, queues, logger });
    const idempotency = createIdempotency({ connection: db, hours: product.limits.api.idempotency_hours });
    const audit = createAuditRepository(db);
    const switches = createSwitches({ db, audit, product, logger });
    const ai = guardedAi(createAiClient(config.ai), switches);
    const usage = createUsage(db);
    const spend = createSpend({ usage, switches, product });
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
      switches,
      signals,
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
      audit,
      switches,
      spend,
      usage,
      metrics,
      recordings: accounts.services.recordings,
      notifications: accounts.services.notifications,
      ledger: accounts.services.ledger,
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
      audit.model,
      switches.model,
      ...accounts.models,
      ...debates.models,
    ];
    for (const model of models) {
      await model.createCollection();
      await model.createIndexes();
    }
    await switches.fresh();
    await warnAboutMigrations(db, logger);
    await debates.services.topics.addStarters();
    await debates.services.evaluatorVersions.remember();
    const support = { db, audit, usage, product, logger, ...accounts.support, ...debates.support };
    const alerts = createAlerts({
      signals,
      redis,
      queues,
      spend,
      dataRequests: accounts.dataRequests,
      versions: debates.services.evaluatorVersions,
      mailer: accounts.services.mailer,
      rules: product.alerts,
      to: config.alertEmail,
      logger,
    });
    const gauges = createGauges({ db, queues, spend, alerts });
    const admin = {
      users: createAdminUsers({
        ...support,
        users: accounts.userRepository,
        account: accounts.services.account,
        registration: accounts.services.auth.registration,
        secret: config.userRefSecret,
      }),
      reviews: createReviews(support),
      jobs: createJobs({ db, queues, audit, keptDays: product.queues.failed_retention_days }),
    };

    return {
      db,
      redis,
      queues,
      events,
      outbox,
      skeleton,
      switches,
      spend,
      metrics,
      signals,
      alerts,
      gauges,
      admin,
      ...accounts.services,
      ...debates.services,
      reapplyDeletions: (options) => accounts.services.ledger.reapply(debates.services.removeDebateAgain, options),
      close,
      onClose: (cleanup) => cleanups.push(cleanup),
      checks: { mongodb: () => pingDatabase(db), redis: () => redis.ping() },
      workerAlive: async () => (await redis.exists('worker:alive')) === 1,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
