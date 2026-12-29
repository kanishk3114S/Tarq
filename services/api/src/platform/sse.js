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
 *   limits: {heartbeat_seconds: number, max_connections: number},
 *   logger: import('pino').Logger,
 * }} dependencies
 */
export function createSse({ events, wakeups, limits, logger }) {
  const open = new Set();

  /**
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {{topic: string, snapshot: () => Promise<{data: object, terminal: boolean}>, endsOn?: Set<string>, onBeat?: () => void}} source `onBeat` runs while the client is there.
   */
  async function serve(req, res, { topic, snapshot, endsOn = TERMINAL, onBeat }) {
    if (open.size >= limits.max_connections) {
      throw new AppError('CAPACITY_REACHED', 'TARQ is full right now. Try again in a minute.', { retryable: true });
    }
    let dirty = false;
    let wake = () => {
      dirty = true;
    };
    const stopListening = await wakeups.listen(events.keyOf(topic), () => wake());
    let cursor = '';
    let first;
    try {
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
      throw error;
    }

    const client = { end: () => res.end() };
    open.add(client);
    let closed = false;
    const closing = new AbortController();
    const heartbeat = setInterval(() => {
      res.write(format({ event: 'heartbeat', data: {} }));
      onBeat?.();
      wake();
    }, limits.heartbeat_seconds * 1000);
    res.on('close', () => {
      closed = true;
      closing.abort();
      clearInterval(heartbeat);
      stopListening();
      open.delete(client);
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
