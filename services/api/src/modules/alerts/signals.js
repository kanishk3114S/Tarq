const MINUTE_MS = 60_000;
const KEPT_SECONDS = 2 * 60 * 60;
const FLUSH_MS = 5000;

/** Everything that is counted by the minute, for all processes together. */
export const SIGNALS = Object.freeze({
  requests: 'requests',
  broken: 'broken_requests',
  turnsDone: 'turns_done',
  turnsFailed: 'turns_failed',
  reportsDone: 'reports_done',
  reportsFailed: 'reports_failed',
  codesSent: 'codes_sent',
  codesFailed: 'codes_failed',
  tokenReuse: 'token_reuse',
});

/**
 * Counts per minute in Redis, because one process alone does not see everything. A count is kept in memory for a moment
 * first, so no request waits for it. Numbers only.
 * @param {{redis: import('ioredis').Redis, logger: import('pino').Logger, now?: () => number}} dependencies
 */
export function createSignals({ redis, logger, now = Date.now }) {
  const keyOf = (minute) => `signals:${minute}`;
  let waiting = new Map();

  async function flush() {
    const batch = waiting;
    waiting = new Map();
    if (!batch.size) return;
    const work = redis.multi();
    for (const [place, by] of batch) {
      const [minute, name] = place.split('|');
      work.hincrby(keyOf(minute), name, by).expire(keyOf(minute), KEPT_SECONDS);
    }
    // Lost counts are worth a line in the log and never a failed request.
    await work.exec().catch((error) => logger.warn({ event: 'signals.lost', err: error }));
  }
  const timer = setInterval(() => void flush(), FLUSH_MS);
  timer.unref();

  return {
    flush,
    /** @param {string} name One of SIGNALS. */
    note(name) {
      const place = `${Math.floor(now() / MINUTE_MS)}|${name}`;
      waiting.set(place, (waiting.get(place) ?? 0) + 1);
    },
    /** All counts of the last minutes, this one included. @param {number} minutes @returns {Promise<Record<string, number>>} */
    async over(minutes) {
      await flush();
      const last = Math.floor(now() / MINUTE_MS);
      const rows = await Promise.all(Array.from({ length: minutes }, (_, back) => redis.hgetall(keyOf(last - back))));
      const sums = {};
      for (const row of rows)
        for (const [name, count] of Object.entries(row)) sums[name] = (sums[name] ?? 0) + Number(count);
      return sums;
    },
    async stop() {
      clearInterval(timer);
      await flush();
    },
  };
}
