import { expect, test } from 'vitest';
import { createLogger } from '../src/platform/logger.js';
import { createSpend } from '../src/modules/spend/service.js';

const DAY = 24 * 60 * 60 * 1000;
const NOON = Date.UTC(2026, 11, 30, 12);

/** The database answers when the test says so. */
const setup = (start = NOON) => {
  const asked = [];
  const clock = { at: start };
  const total = (since) =>
    new Promise((resolve) => asked.push({ since, answer: (rupees) => resolve({ micros: rupees * 1e6, calls: 1 }) }));
  const spend = createSpend({
    usage: { total, byProvider: async () => [], byMode: async () => [], perPerson: async () => [] },
    switches: { fresh: async () => {}, cap: () => 100 },
    product: {
      prices: { inr_per_usd: 1, checked_on: '2026-12-01' },
      budgets: { alert_ratio: 0.7, degrade_ratio: 0.9 },
    },
    now: () => clock.at,
  });
  return { spend, asked, clock };
};
const soon = () => new Promise((resolve) => setImmediate(resolve));

test('many at once ask the database once, and the answer is kept for a moment', async () => {
  const { spend, asked, clock } = setup();
  const all = Promise.all([spend.today(), spend.today(), spend.today()]);
  asked[0].answer(40);
  expect((await all).map(({ spent }) => spent)).toEqual([40, 40, 40]);
  await spend.today();
  expect(asked).toHaveLength(1);
  clock.at += 16_000;
  const later = spend.today();
  asked[1].answer(95);
  expect((await later).stage).toBe('saving');
});

test('the admin report never uses an answer that was asked for before it, and an old answer does not come back', async () => {
  const { spend, asked } = setup();
  const early = spend.today();
  const report = spend.report();
  expect(asked).toHaveLength(2);
  asked[1].answer(100);
  await soon();
  asked[0].answer(10);
  await early;
  asked.slice(2).forEach(({ answer }) => answer(100));
  expect(await report).toMatchObject({ stage: 'full', used_ratio: 1 });
  expect((await spend.today()).spent).toBe(100);
});

test('a new day starts at zero, also when the old day is still being counted', async () => {
  const { spend, asked, clock } = setup(Date.UTC(2026, 11, 30, 23, 59, 59));
  const before = spend.today();
  clock.at += 2000;
  const after = spend.today();
  expect(asked.map(({ since }) => since.getTime())).toEqual([NOON - DAY / 2, NOON + DAY / 2]);
  asked[1].answer(0);
  asked[0].answer(100);
  expect([(await before).stage, (await after).stage]).toEqual(['full', 'normal']);
  expect((await spend.today()).stage).toBe('normal');
});

test('a question that failed is asked again', async () => {
  let calls = 0;
  const broken = createSpend({
    usage: {
      total: async () => {
        calls += 1;
        if (calls === 1) throw new Error('down');
        return { micros: 0 };
      },
    },
    switches: { fresh: async () => {}, cap: () => null },
    product: { prices: { inr_per_usd: 1 }, budgets: { alert_ratio: 0.7, degrade_ratio: 0.9 } },
  });
  await expect(broken.today()).rejects.toThrow('down');
  expect((await broken.today()).stage).toBe('normal');
});

test('what a person said or repaired never reaches a log (SEC-07)', () => {
  let line = '';
  const logger = createLogger({ service: 'test', level: 'info' }, { write: (text) => (line += text) });
  logger.info({ event: 'x', content: 'my argument', attempt: 'my repair', attempts: 3 });
  expect(line).not.toMatch(/my argument|my repair/);
  expect(JSON.parse(line).attempts).toBe(3);
});
