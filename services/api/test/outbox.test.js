import { expect, test, vi } from 'vitest';
import { createOutbox } from '../src/modules/outbox/service.js';

const logger = { info: vi.fn() };
const pause = () => new Promise((resolve) => setImmediate(resolve));

function setUp(add) {
  const waiting = [];
  const state = { sent: [], looking: 0, most: 0 };
  const repository = {
    async claimNext() {
      state.looking += 1;
      state.most = Math.max(state.most, state.looking);
      const row = waiting.shift() ?? null;
      await pause();
      state.looking -= 1;
      return row;
    },
    markSent: async () => {},
  };
  const queues = { turn: { add: add ?? (async (_name, _payload, { jobId }) => state.sent.push(jobId)) } };
  const put = (id) => waiting.push({ _id: id, queue: 'turn', name: 'reply', job_id: id, payload: {} });
  return { outbox: createOutbox({ repository, queues, logger }), state, put };
}

test('many at once do not fight over the same row, and each finds its own row sent', async () => {
  const { outbox, state, put } = setUp();
  await Promise.all(
    Array.from({ length: 30 }, async (_, index) => {
      for (let step = 0; step < index % 5; step += 1) await pause();
      put(`job-${index}`);
      await outbox.relay();
      expect(state.sent).toContain(`job-${index}`);
    }),
  );
  expect(state.sent).toHaveLength(30);
  expect(new Set(state.sent).size).toBe(30);
  expect(state.most).toBe(1);
});

test('a queue that is down does not stop the next try', async () => {
  let isDown = true;
  const sent = [];
  const { outbox, put } = setUp(async (_name, _payload, { jobId }) => {
    if (isDown) throw new Error('down');
    sent.push(jobId);
  });
  put('first');
  await expect(outbox.relay()).rejects.toThrow('down');
  isDown = false;
  put('second');
  expect(await outbox.relay()).toBe(1);
  expect(sent).toEqual(['second']);
});
