const PREFIX = 'events:';
const EVENT_ID = /^\d{1,20}-\d{1,20}$/;
const PAGE = 200;

// Atomic: the same event key is added once, however many times a crashed job is repeated.
const PUBLISH_ONCE = `
local existing = redis.call('HGET', KEYS[2], ARGV[1])
if existing then return existing end
local id = redis.call('XADD', KEYS[1], 'MAXLEN', '~', ARGV[5], '*', 'event', ARGV[2], 'data', ARGV[3])
redis.call('HSET', KEYS[2], ARGV[1], id)
redis.call('EXPIRE', KEYS[1], ARGV[4])
redis.call('EXPIRE', KEYS[2], ARGV[4])
redis.call('PUBLISH', KEYS[1], id)
return id`;

const parse = ([id, fields]) => ({ id, event: fields[1], data: JSON.parse(fields[3]) });

/**
 * Live events in Redis Streams (PRD 38). Ids only grow, and the stream lives 1 h past its last event (EVENT-01).
 * @param {import('ioredis').Redis} redis
 * @param {{retention_seconds: number, max_events: number}} limits
 */
export function createEventStream(redis, limits) {
  const keyOf = (topic) => `${PREFIX}${topic}`;
  return {
    keyOf,
    /**
     * @param {string} topic
     * @param {string} eventKey Identifies the event, for example `sentence:1`.
     * @param {string} event
     * @param {object} data
     * @returns {Promise<string>} The event id, the original one if it was already published.
     */
    async publishOnce(topic, eventKey, event, data) {
      const key = keyOf(topic);
      return /** @type {string} */ (
        await redis.eval(
          PUBLISH_ONCE,
          2,
          key,
          `${key}:published`,
          eventKey,
          event,
          JSON.stringify(data),
          limits.retention_seconds,
          limits.max_events,
        )
      );
    },
    /** Id of the newest event, or `0-0`. @param {string} topic */
    async lastId(topic) {
      const [entry] = await redis.xrevrange(keyOf(topic), '+', '-', 'COUNT', 1);
      return entry?.[0] ?? '0-0';
    },
    /** True when `id` is still in the stream, so everything after it can be replayed (EVENT-02). @param {string} topic @param {unknown} id */
    async canResumeFrom(topic, id) {
      if (typeof id !== 'string' || !EVENT_ID.test(id)) return false;
      const found = await redis.xrange(keyOf(topic), id, id, 'COUNT', 1);
      return found.length === 1;
    },
    /** Events strictly after `id`, oldest first. @param {string} topic @param {string} id */
    async after(topic, id) {
      const entries = await redis.xrange(keyOf(topic), `(${id}`, '+', 'COUNT', PAGE);
      return entries.map(parse);
    },
  };
}

/**
 * One subscriber connection wakes every open event stream in this process, so clients do not each need a connection.
 * @param {import('ioredis').Redis} subscriber
 */
export function createWakeups(subscriber) {
  const listeners = new Map();
  subscriber.on('message', (channel) => listeners.get(channel)?.forEach((wake) => wake()));
  return {
    /** @param {string} key @param {() => void} wake @returns {Promise<() => void>} Call to stop listening. */
    async listen(key, wake) {
      const existing = listeners.get(key) ?? new Set();
      listeners.set(key, existing);
      existing.add(wake);
      await subscriber.subscribe(key);
      return () => {
        existing.delete(wake);
        if (existing.size === 0 && listeners.get(key) === existing) {
          listeners.delete(key);
          subscriber.unsubscribe(key).catch(() => subscriber.emit('error', new Error('unsubscribe failed')));
        }
      };
    },
  };
}
