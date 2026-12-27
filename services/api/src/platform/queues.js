import { Queue } from 'bullmq';

/** The seven queues of PRD 37. */
export const QUEUE_NAMES = ['turn', 'transcription', 'evaluation', 'media', 'email', 'account', 'maintenance'];

const COMPLETED_KEPT_SECONDS = 24 * 60 * 60;

/**
 * Default options for jobs on one queue: attempts, backoff, and 14 days of failed jobs (JOB-05).
 * @param {ReturnType<typeof import('./product-config.js').loadProductConfig>['queues']} settings
 * @param {string} name
 */
export function jobOptions(settings, name) {
  const { attempts, backoff_type: type, backoff_ms: delay } = settings.queues[name];
  return {
    attempts,
    backoff: { type, delay },
    // Email jobs hold an encrypted message, so a sent one goes at once.
    removeOnComplete: name === 'email' ? true : { age: COMPLETED_KEPT_SECONDS, count: 5000 },
    removeOnFail: { age: settings.failed_retention_days * 24 * 60 * 60 },
  };
}

/**
 * @param {import('ioredis').Redis} connection
 * @param {ReturnType<typeof import('./product-config.js').loadProductConfig>['queues']} settings
 * @param {import('pino').Logger} logger
 */
export function createQueues(connection, settings, logger) {
  const queues = Object.fromEntries(
    QUEUE_NAMES.map((name) => {
      const queue = new Queue(name, { connection, defaultJobOptions: jobOptions(settings, name) });
      queue.on('error', (error) => logger.error({ event: 'queue.error', queue: name, err: error }));
      return [name, queue];
    }),
  );
  return { ...queues, close: () => Promise.all(QUEUE_NAMES.map((name) => queues[name].close())) };
}
