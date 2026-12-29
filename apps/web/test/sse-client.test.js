import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { KNOWN_EVENTS, followEvents, parseEvents } from '../src/lib/sse-client.js';

const encoder = new TextEncoder();
const body = (...chunks) =>
  new ReadableStream({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk));
      controller.close();
    },
  });
const line = (id, event, data) => `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const collect = async (stream) => {
  const events = [];
  for await (const event of parseEvents(stream)) events.push(event);
  return events;
};

describe('parseEvents', () => {
  test('reads events split at any byte, including inside a Hindi letter', async () => {
    const bytes = encoder.encode(line('1-0', 'reply.delta', { text: 'नमस्ते' }) + line('2-0', 'done', {}));
    for (let at = 1; at < bytes.length; at += 1) {
      const events = await collect(body(bytes.slice(0, at), bytes.slice(at)));
      expect(events.map(({ id }) => id)).toEqual(['1-0', '2-0']);
      expect(JSON.parse(events[0].data).text).toBe('नमस्ते');
    }
  });
  test('accepts every line ending, comments and several data lines', async () => {
    const events = await collect(body(': hello\r\nid: 1-0\r\nevent: state\r\ndata: {\r\ndata: }\r\n\r\n'));
    expect(events).toEqual([{ id: '1-0', event: 'state', data: '{\n}' }]);
  });
  test('leaves out an event the server never finished', async () => {
    expect(await collect(body('id: 1-0\nevent: state\ndata: {}\n'))).toEqual([]);
  });
});

test('knows every event the contract has, so none is dropped in silence', () => {
  const text = readFileSync('../../packages/contracts/schemas/sse-event.schema.json', 'utf8');
  const inContract = [...text.matchAll(/"const": "([a-z_.]+)"/g)].map(([, name]) => name);
  expect([...KNOWN_EVENTS].toSorted()).toEqual(inContract.toSorted());
});

describe('followEvents', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }));
  afterEach(() => vi.useRealTimers());

  const follow = (responses, options = {}) => {
    const seen = { events: [], statuses: [], requests: [], fatal: [] };
    const fetchImpl = vi.fn(async (_url, init) => {
      seen.requests.push(init.headers['last-event-id'] ?? null);
      const next = responses.shift();
      if (!next) throw new TypeError('offline');
      return next;
    });
    const handle = followEvents({
      url: 'http://api.test/events',
      fetchImpl,
      random: () => 0.5,
      isTerminal: ({ event }) => event === 'done',
      onEvent: (event) => seen.events.push(event),
      onStatus: (status) => seen.statuses.push(status),
      onFatal: (failure) => seen.fatal.push(failure),
      ...options,
    });
    return { ...seen, handle, fetchImpl };
  };
  const ok = (...chunks) => new Response(body(...chunks), { status: 200 });

  test('resumes from the last id, without repeats or gaps', async () => {
    const run = follow([
      ok(line('1-0', 'state', {}), line('2-0', 'reply.delta', { index: 0 })),
      ok(line('2-0', 'reply.delta', { index: 0 }), line('3-0', 'reply.delta', { index: 1 }), line('4-0', 'done', {})),
    ]);
    await vi.advanceTimersByTimeAsync(1100);
    expect(run.requests).toEqual([null, '2-0']);
    expect(run.events.map(({ id }) => id)).toEqual(['1-0', '2-0', '3-0', '4-0']);
    expect(run.statuses).toEqual(['connecting', 'live', 'reconnecting', 'live', 'closed']);
  });

  test('compares ids as numbers, not as text', async () => {
    const run = follow([ok(line('9-0', 'reply.delta', {}), line('10-0', 'reply.delta', {}), line('10-1', 'done', {}))]);
    await vi.advanceTimersByTimeAsync(0);
    expect(run.events.map(({ id }) => id)).toEqual(['9-0', '10-0', '10-1']);
  });

  test('takes a fresh state even when its id is older', async () => {
    const run = follow([
      ok(line('5-0', 'reply.delta', {}), line('0-0', 'state', { fresh: true }), line('6-0', 'done', {})),
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect(run.events.map(({ event }) => event)).toEqual(['reply.delta', 'state', 'done']);
  });

  test('ignores unknown events, heartbeats and unreadable data', async () => {
    const run = follow([
      ok(
        line('1-0', 'brand.new', {}),
        'event: heartbeat\ndata: {}\n\n',
        'id: 2-0\nevent: reply.delta\ndata: {oops\n\n',
        line('3-0', 'done', {}),
      ),
    ]);
    await vi.advanceTimersByTimeAsync(0);
    expect(run.events.map(({ event }) => event)).toEqual(['done']);
  });

  test('waits 1, 2, 5, 10 and 10 seconds between tries', async () => {
    const run = follow([]);
    const waits = [];
    let last = Date.now();
    run.fetchImpl.mockImplementation(async () => {
      waits.push(Date.now() - last);
      last = Date.now();
      throw new TypeError('offline');
    });
    await vi.advanceTimersByTimeAsync(28_500);
    expect(waits).toEqual([1000, 2000, 5000, 10_000, 10_000]);
    run.handle.close();
  });

  test('polls after 30 seconds without a stream, and stops at the end', async () => {
    const poll = vi.fn(async () => ({ event: 'done', data: {} }));
    const run = follow([], { poll });
    await vi.advanceTimersByTimeAsync(29_000);
    expect(poll).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(poll).toHaveBeenCalledTimes(1);
    expect(run.statuses).toEqual(['connecting', 'reconnecting', 'polling', 'closed']);
  });

  test('gives up on an address that does not exist, but not on rate limits', async () => {
    const gone = follow([new Response('{}', { status: 404 })]);
    await vi.advanceTimersByTimeAsync(0);
    expect(gone.fatal).toMatchObject([{ status: 404 }]);
    expect(gone.statuses.at(-1)).toBe('closed');

    const busy = follow([new Response('{}', { status: 429 }), ok(line('1-0', 'done', {}))]);
    await vi.advanceTimersByTimeAsync(1100);
    expect(busy.events).toHaveLength(1);
  });

  test('treats a silent line as dead after 40 seconds', async () => {
    let signal;
    const run = follow([], {
      fetchImpl: async (_url, init) => {
        signal = init.signal;
        return new Response(
          new ReadableStream({
            start: (controller) => init.signal.addEventListener('abort', () => controller.error(new Error('cut'))),
          }),
        );
      },
    });
    await vi.advanceTimersByTimeAsync(39_000);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1100);
    expect(signal.aborted).toBe(true);
    run.handle.close();
  });

  test('close stops everything', async () => {
    const run = follow([]);
    await vi.advanceTimersByTimeAsync(0);
    run.handle.close();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run.fetchImpl).toHaveBeenCalledTimes(1);
  });
});
