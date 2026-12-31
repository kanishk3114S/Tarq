import { Worker } from 'bullmq';
import { createContainer } from './container.js';
import { reportAiLink } from './platform/ai-client.js';
import { createBlockingRedis } from './platform/redis.js';
import { SIGNALS } from './modules/alerts/signals.js';
import { startMetricsServer } from './platform/metrics-server.js';
import { workers } from './workers/index.js';

const RELAY_INTERVAL_MS = 1000;
const FINISH_LIMIT_MS = 50_000;
const ALIVE_KEY = 'worker:alive';
const ALIVE_TTL_MS = 45_000;
const ALIVE_EVERY_MS = 15_000;
// A dead worker's live turn is picked up within about 15 s instead of BullMQ's default minute.
const LOCK_MS = 10_000;
const STALLED_CHECK_MS = 5000;
const MAX_STALLS = 3;
/** The nightly check runs when India sleeps and nobody is about to have a new day. */
const SCHEDULES = {
  sweep: { every: 60_000 },
  watch: { every: 60_000 },
  remind: { every: 15 * 60_000 },
  'check-numbers': { pattern: '30 21 * * *', tz: 'UTC' },
  'check-orphans': { pattern: '0 22 * * 0', tz: 'UTC' },
};

/** What a finished or given up job says to the alerts (PRD 55). Repeats of a job that worked in the end say nothing. */
const OUTCOMES = {
  turn: [SIGNALS.turnsDone, SIGNALS.turnsFailed],
  transcription: [SIGNALS.turnsDone, SIGNALS.turnsFailed],
  evaluation: [SIGNALS.reportsDone, SIGNALS.reportsFailed],
};

/** Start the queue consumers and the outbox relay. @param {{config: any, product: any, logger: import('pino').Logger}} context */
export async function startWorker({ config, product, logger }) {
  const container = await createContainer({ config, product, logger });
  const connection = createBlockingRedis(config.redisUrl, logger);
  container.onClose(() => connection.disconnect());
  const giveUp = new AbortController();
  const { metrics, signals, gauges } = container;
  const count = (queue, outcome) => {
    metrics.count('jobs', { queue, outcome });
    const signal = OUTCOMES[queue]?.[['done', 'given_up'].indexOf(outcome)];
    if (signal) signals.note(signal);
  };

  const running = Object.entries(workers).map(([queue, definition]) => {
    const { concurrency, timeout_ms: timeoutMs } = product.queues.queues[queue];
    const process = async (job) => {
      const startedAt = performance.now();
      const ids = { queue, job_id: job.id, request_id: job.data.request_id, attempt: job.attemptsMade + 1 };
      logger.info({ event: 'job.started', ...ids });
      const signal = AbortSignal.any([giveUp.signal, AbortSignal.timeout(timeoutMs)]);
      try {
        await definition.process({ job, signal, container });
        logger.info({
          event: 'job.finished',
          ...ids,
          duration_ms: Math.round(performance.now() - startedAt),
          outcome: 'ok',
        });
        metrics.time('job', { queue }, performance.now() - startedAt);
        count(queue, 'done');
      } catch (error) {
        logger.error({
          event: 'job.finished',
          ...ids,
          duration_ms: Math.round(performance.now() - startedAt),
          outcome: 'error',
          err: error,
        });
        count(queue, 'failed');
        // The list of failed jobs shows this code and never the message (JOB-05).
        await job.updateProgress({ code: error?.code ?? 'INTERNAL_ERROR' }).catch(() => {});
        throw error;
      }
    };
    const worker = new Worker(queue, process, {
      connection,
      concurrency,
      lockDuration: LOCK_MS,
      stalledInterval: STALLED_CHECK_MS,
      maxStalledCount: MAX_STALLS,
    });
    worker.on('error', (error) => logger.error({ event: 'worker.error', queue, err: error }));
    worker.on('failed', (job, error) => {
      if (!job) return;
      const finish = async () => {
        if ((await job.getState()) !== 'failed') return;
        count(queue, 'given_up');
        logger.error({ event: 'job.exhausted', queue, job_id: job.id, request_id: job.data.request_id, err: error });
        await definition.exhausted?.({ job, error, container });
      };
      finish().catch((cause) => logger.error({ event: 'job.exhausted_failed', queue, job_id: job.id, err: cause }));
    });
    return worker;
  });
  await Promise.all(running.map((worker) => worker.waitUntilReady()));
  for (const [name, repeat] of Object.entries(SCHEDULES)) {
    await container.queues.maintenance.upsertJobScheduler(name, repeat, { name, data: {} });
  }

  const beat = () =>
    container.redis
      .set(ALIVE_KEY, String(Date.now()), 'PX', ALIVE_TTL_MS)
      .catch((error) => logger.warn({ event: 'worker.heartbeat_failed', err: error }));
  await beat();
  const beatTimer = setInterval(() => void beat(), ALIVE_EVERY_MS);
  beatTimer.unref();

  let stopped = false;
  let relayTimer;
  const relay = async () => {
    try {
      await container.outbox.relay();
    } catch (error) {
      logger.error({ event: 'outbox.relay_failed', err: error });
    }
    if (!stopped) relayTimer = setTimeout(relay, RELAY_INTERVAL_MS);
  };
  const relaying = relay();
  if (['staging', 'production'].includes(config.appEnv)) void reportAiLink({ ...config.ai, logger });

  const numbers = await startMetricsServer({
    ...config.metrics,
    logger,
    render: async () => metrics.render(await gauges()),
  });

  return {
    container,
    metricsPort: numbers.port,
    /** Stop taking jobs, let current ones finish, and hand back any that do not (PRD 54.3). */
    async stop() {
      stopped = true;
      clearTimeout(relayTimer);
      clearInterval(beatTimer);
      await container.redis.del(ALIVE_KEY).catch(() => {});
      const timer = setTimeout(() => giveUp.abort(new Error('Worker is shutting down')), FINISH_LIMIT_MS);
      await Promise.all([relaying, ...running.map((worker) => worker.close())]);
      clearTimeout(timer);
      await numbers.stop();
      await container.close();
    },
  };
}
