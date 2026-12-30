import { EventEmitter } from 'node:events';
import { expect, test, vi } from 'vitest';
import { createSse } from '../src/platform/sse.js';
import { until } from './helpers.js';

const logger = { warn: vi.fn(), error: vi.fn() };
const limits = { heartbeat_seconds: 0.02, max_connections: 5, connections_per_person: 2 };

function setUp() {
  const stopped = vi.fn();
  const events = {
    keyOf: (topic) => topic,
    canResumeFrom: async () => false,
    lastId: async () => '0-0',
    after: async () => [],
  };
  const sse = createSse({ events, wakeups: { listen: async () => stopped }, limits, logger });
  const visit = (options = {}) => {
    const res = Object.assign(new EventEmitter(), {
      locals: {},
      text: '',
      write: (part) => Boolean((res.text += part)),
      status: () => res,
      set: () => res,
      flushHeaders: () => {},
      end: vi.fn(() => res.emit('close')),
    });
    const snapshot = async () => ({ data: {}, terminal: false });
    const done = sse.serve({ get: () => undefined }, res, { topic: 'dbt', snapshot, ...options });
    return { res, done };
  };
  return { sse, stopped, visit };
}

test('one person cannot take every place', async () => {
  const { sse, visit } = setUp();
  const mine = [visit({ owner: 'me' }), visit({ owner: 'me' })];
  await expect(visit({ owner: 'me' }).done).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  await Promise.all(mine.map(({ done }) => done));
  await visit({ owner: 'you' }).done;
  mine[0].res.emit('close');
  await visit({ owner: 'me' }).done;
  expect(sse.connections).toBe(3);
  sse.closeAll();
  expect(sse.connections).toBe(0);
});

test('a line that is open ends soon after the sign-in ended', async () => {
  const { sse, stopped, visit } = setUp();
  let isWelcome = true;
  const { res, done } = visit({ owner: 'me', isWelcome: async () => isWelcome });
  await done;
  await until(() => res.text.includes('heartbeat'));
  expect(res.end).not.toHaveBeenCalled();
  isWelcome = false;
  await until(() => res.end.mock.calls.length > 0);
  expect(sse.connections).toBe(0);
  expect(stopped).toHaveBeenCalled();
});

test('a store that is away for a moment throws nobody out', async () => {
  const { sse, visit } = setUp();
  const { res, done } = visit({ isWelcome: () => Promise.reject(new Error('away')) });
  await done;
  await until(() => logger.warn.mock.calls.length > 1);
  expect(res.end).not.toHaveBeenCalled();
  sse.closeAll();
});

test('whoever leaves before the first look arrives leaves nothing behind', async () => {
  const { sse, stopped, visit } = setUp();
  let arrive;
  const { res, done } = visit({ owner: 'me', snapshot: () => new Promise((resolve) => (arrive = resolve)) });
  await until(() => arrive);
  res.emit('close');
  arrive({ data: {}, terminal: false });
  await done;
  expect([sse.connections, stopped.mock.calls.length, res.text]).toEqual([0, 1, '']);
});

test('a stream ends cleanly at max_stream_seconds so clients reconnect without error', async () => {
  const stopped = vi.fn();
  const sse = createSse({
    events: { keyOf: (t) => t, canResumeFrom: async () => false, lastId: async () => '1-0', after: async () => [] },
    wakeups: { listen: async () => stopped },
    limits: { heartbeat_seconds: 10, max_stream_seconds: 0.08, max_connections: 5, connections_per_person: 2 },
    logger,
  });
  const res = Object.assign(new EventEmitter(), {
    locals: {},
    text: '',
    write: (part) => Boolean((res.text += part)),
    status: () => res,
    set: () => res,
    flushHeaders: () => {},
    end: vi.fn(() => res.emit('close')),
  });
  await sse.serve({ get: () => undefined }, res, {
    topic: 'dbt',
    snapshot: async () => ({ data: { ok: true }, terminal: false }),
  });
  await until(() => res.end.mock.calls.length > 0);
  expect(res.text).not.toContain('event: error');
  expect(sse.connections).toBe(0);
  expect(stopped).toHaveBeenCalled();
});
