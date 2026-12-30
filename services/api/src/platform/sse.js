import { once } from 'node:events';
import { AppError } from './errors.js';

/** Where one stream is one piece of work, these end it. A debate goes on. */
const TERMINAL = new Set(['done', 'turn.failed']);

const format = ({ id, event, data }) => `${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

/**
 * Serves a topic as server-sent events (PRD 38). A new client gets a full `state` first. A returning client
 * gets exactly what it missed, or a fresh `state` when its last id is too old (EVENT-02).
 * @param {{
 *   events: ReturnType<typeof import('./event-stream.js').createEventStream>,
 *   wakeups: ReturnType<typeof import('./event-stream.js').createWakeups>,
 *   limits: {heartbeat_seconds: number, max_stream_seconds?: number, max_connections: number, connections_per_person: number},
 *   logger: import('pino').Logger,
 * }} dependencies
 */
export function createSse({ events, wakeups, limits, logger }) {
  const open = new Set();
  const countOf = (owner) => [...open].filter((client) => client.owner === owner).length;

  /**
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {{topic: string, snapshot: () => Promise<{data: object, terminal: boolean}>, endsOn?: Set<string>, onBeat?: () => void, owner?: string, isWelcome?: () => Promise<boolean>}} source `onBeat` runs while the client is there. `isWelcome` is asked at each heartbeat: signing out ends what is already open.
   */
  async function serve(req, res, { topic, snapshot, endsOn = TERMINAL, onBeat, owner, isWelcome }) {
    if (open.size >= limits.max_connections) {
      throw new AppError('CAPACITY_REACHED', 'TARQ is full right now. Try again in a minute.', { retryable: true });
    }
    if (owner && countOf(owner) >= limits.connections_per_person) {
      throw new AppError('RATE_LIMITED', 'This is open in many tabs already. Close one and try again.', {
        retryable: true,
      });
    }
    // Counted from here on, so that many at once cannot all find room.
    const client = { owner, end: () => res.end() };
    open.add(client);
    const closing = new AbortController();
    let closed = false;
    // From the start: whoever leaves while the first look is on its way gives the place back too.
    res.on('close', () => {
      closed = true;
      closing.abort();
      open.delete(client);
    });
    let dirty = false;
    let wake = () => {
      dirty = true;
    };
    let stopListening = () => {};
    let cursor = '';
    let first;
    try {
      stopListening = await wakeups.listen(events.keyOf(topic), () => wake());
      const lastEventId = req.get('last-event-id');
      if (await events.canResumeFrom(topic, lastEventId)) {
        cursor = /** @type {string} */ (lastEventId);
      } else {
        // Read the position before the snapshot: work is saved before it is published, so nothing falls between.
        cursor = await events.lastId(topic);
      }
      first = await snapshot();
      if (cursor === lastEventId) first = { ...first, resumed: true };
    } catch (error) {
      stopListening();
      open.delete(client);
      throw error;
    }

    if (closed) {
      stopListening();
      return;
    }
    const leaveIfUnwelcome = async () => {
      try {
        if (!(await isWelcome()) && !closed) res.end();
      } catch (error) {
        // The store is away for a moment. The next heartbeat asks again.
        logger.warn({ event: 'sse.welcome_unknown', request_id: res.locals.requestId, err: error });
      }
    };
    const heartbeat = setInterval(() => {
      if (isWelcome) void leaveIfUnwelcome();
      res.write(format({ event: 'heartbeat', data: {} }));
      onBeat?.();
      wake();
    }, limits.heartbeat_seconds * 1000);
    // End cleanly before platform request limits cut the socket; browsers reconnect from Last-Event-ID.
    const maxAge = limits.max_stream_seconds
      ? setTimeout(() => {
          if (!closed) res.end();
        }, limits.max_stream_seconds * 1000)
      : null;
    maxAge?.unref();
    res.on('close', () => {
      clearInterval(heartbeat);
      if (maxAge) clearTimeout(maxAge);
      stopListening();
    });

    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    const send = async (event) => {
      if (!res.write(format(event)) && !closed) {
        await once(res, 'drain', { signal: closing.signal }).catch(() => {});
      }
    };

    let pumping = false;
    const pump = async () => {
      if (pumping || closed) {
        dirty = true;
        return;
      }
      pumping = true;
      try {
        do {
          dirty = false;
          const batch = await events.after(topic, cursor);
          for (const event of batch) {
            if (closed) return;
            await send(event);
            cursor = event.id;
            if (endsOn.has(event.event)) {
              res.end();
              return;
            }
          }
          if (batch.length > 0) dirty = true;
        } while (dirty && !closed);
      } catch (error) {
        logger.error({ event: 'sse.pump_failed', request_id: res.locals.requestId, err: error });
        res.end();
      } finally {
        pumping = false;
      }
    };

    if (!first.resumed) await send({ id: cursor, event: 'state', data: first.data });
    wake = () => void pump();
    await pump();
    // The work ended before this client arrived, so no further event will ever come.
    if (first.terminal && !closed) res.end();
  }

  return {
    serve,
    /** End every stream so clients reconnect elsewhere during a deployment. */
    closeAll: () => open.forEach((client) => client.end()),
    get connections() {
      return open.size;
    },
  };
}
