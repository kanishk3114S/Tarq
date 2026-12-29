import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { drill } from '../../../infra/scripts/alert-drill.mjs';
import { importCalibration } from '../src/commands/import-calibration.js';
import { SIGNALS } from '../src/modules/alerts/signals.js';
import { createMetrics } from '../src/platform/metrics.js';
import { loadProductConfig } from '../src/platform/product-config.js';
import { until } from './helpers.js';
import { startAccounts } from './people.js';

const REQUEST = 'req_000000000000000000000001';
const HOUR = 60 * 60 * 1000;
let app;
let container;
beforeAll(async () => {
  app = await startAccounts(18, { env: { METRICS_PORT: '0', ALERT_EMAIL: 'oncall@example.com' } });
  container = app.worker.container;
  // The one that runs by itself would answer first.
  await container.queues.maintenance.removeJobScheduler('watch');
});
afterAll(() => app.stop());
beforeEach(async () => {
  await Promise.all([app.api.container.signals.flush(), container.signals.flush()]);
  const old = await app.redis.keys('signals:*');
  await app.redis.del('alerts:open', ...old);
});
const note = (name, times) => {
  for (let index = 0; index < times; index += 1) container.signals.note(name);
};
const check = () => container.alerts.check(REQUEST);

test('the drill: every rule fires above its limit, is told once, and has a runbook', async () => {
  const rows = await drill();
  expect(rows).toHaveLength(10);
  expect(rows.filter(({ problems }) => problems.length)).toEqual([]);
});

// First, before any other alert has sent an email.
test('an open alert is told once by email, and once more when it is over', async () => {
  const mails = () => app.mail.messages.filter(({ to }) => to.includes('oncall@example.com'));
  const before = mails().length;
  note(SIGNALS.tokenReuse, 9);
  await check();
  await check();
  await until(() => mails().length === before + 1);
  expect(mails().at(-1).subject).toBe('TARQ alert open: token_reuse');
  await app.redis.del(...(await app.redis.keys('signals:*')));
  await check();
  await until(() => mails().length === before + 2);
  expect(mails().at(-1).subject).toBe('TARQ alert over: token_reuse');
});

describe('each alert, from what really happens (PRD 55)', () => {
  test.each([
    ['core_api_failing', SIGNALS.requests, SIGNALS.broken, 100, 2, 3],
    ['turns_failing', SIGNALS.turnsDone, SIGNALS.turnsFailed, 95, 5, 6],
    ['evaluations_failing', SIGNALS.reportsDone, SIGNALS.reportsFailed, 95, 5, 6],
    ['codes_not_delivered', SIGNALS.codesSent, SIGNALS.codesFailed, 95, 5, 6],
  ])('%s: quiet at the limit, open above it', async (key, good, bad, most, atLimit, above) => {
    note(good, most);
    note(bad, atLimit);
    expect(await check()).not.toContain(key);
    note(bad, above - atLimit);
    expect(await check()).toContain(key);
  });

  test('one failure of one says nothing yet', async () => {
    note(SIGNALS.turnsFailed, 1);
    expect((await container.alerts.measure()).turns_failing).toBeNull();
    expect(await check()).toEqual([]);
  });

  test('turn_queue_is_late: the oldest job waits, not how many there are', async () => {
    const { turn } = container.queues;
    await turn.pause();
    await turn.add('nobody', { request_id: REQUEST }, { jobId: 'late.one', timestamp: Date.now() - 20_000 });
    expect((await container.alerts.measure()).turn_queue_is_late).toBeGreaterThan(15);
    expect(await check()).toContain('turn_queue_is_late');
    await (await turn.getJob('late.one')).remove();
    await turn.resume();
  });

  test('token_reuse: five in ten minutes', async () => {
    note(SIGNALS.tokenReuse, 4);
    expect(await check()).not.toContain('token_reuse');
    note(SIGNALS.tokenReuse, 1);
    expect(await check()).toContain('token_reuse');
  });

  test('deletion_stuck: 48 hours after it was due', async () => {
    const requests = app.db.collection('data_requests');
    const row = (hours) => ({ type: 'deletion', status: 'running', run_after: new Date(Date.now() - hours * HOUR) });
    await requests.insertOne({ _id: 'dat_stuck', ...row(47) });
    expect(await check()).not.toContain('deletion_stuck');
    await requests.updateOne({ _id: 'dat_stuck' }, { $set: row(49) });
    expect(await check()).toContain('deletion_stuck');
    await requests.deleteOne({ _id: 'dat_stuck' });
  });

  test('calibration_drift: the same set again, more than three points away', async () => {
    const product = loadProductConfig();
    const { id } = await container.evaluatorVersions.running();
    const report = { evaluator_version: id, gates: {}, dataset: 'starter.v1', items: 12, noise_band: 4 };
    await importCalibration(app.db, { ...report, mean_score: 60 }, product);
    expect(await check()).not.toContain('calibration_drift');
    await importCalibration(app.db, { ...report, mean_score: 63.5 }, product);
    expect(await check()).toContain('calibration_drift');
    await importCalibration(app.db, { ...report, mean_score: 90, items: 60 }, product);
    expect(await check()).not.toContain('calibration_drift');
  });

  test('the spending limits are those that the spending rules use', () => {
    const { alerts, budgets } = loadProductConfig();
    const over = Object.fromEntries(alerts.rules.map((rule) => [rule.key, rule.over]));
    expect(over).toMatchObject({
      spend_is_high: budgets.alert_ratio,
      spend_is_nearly_used_up: budgets.degrade_ratio,
    });
  });
});

describe('metrics (OBS-03)', () => {
  const read = async ({ metricsPort }) => (await fetch(`http://127.0.0.1:${metricsPort}/metrics`)).text();

  test('requests, codes and jobs of real people are counted, and nobody can be found in it', async () => {
    const person = await app.person();
    await person.get('/users/me');
    const text = await read(app.api);
    expect(text).toMatch(/tarq_http_requests_total\{method="GET",route="[^"]+\/users\/me[^"]*",status="200"\} \d+/);
    expect(text).toMatch(/tarq_http_ms_bucket\{.*le="300"\} \d+/);
    expect(text).toContain('tarq_sse_connections 0');
    expect(text).toMatch(/tarq_queue_jobs\{queue="turn",state="waiting"\} 0/);
    expect(text).toContain('tarq_spend_today_ratio 0');
    expect(await read(app.worker)).toMatch(/tarq_jobs_total\{queue="email",outcome="done"\} \d+/);
    for (const mark of [person.email, person.id, '127.0.0.1']) expect(text).not.toContain(mark);
    await container.signals.flush();
    expect((await container.signals.over(5))[SIGNALS.codesSent]).toBeGreaterThan(0);
  });

  test('the public api has no such address, and the private one has no other', async () => {
    const origin = `http://127.0.0.1:${app.api.server.address().port}`;
    for (const path of ['/metrics', '/api/v1/metrics']) expect((await fetch(origin + path)).status).toBe(404);
    expect((await fetch(`http://127.0.0.1:${app.api.metricsPort}/api/v1/health/live`)).status).toBe(404);
  });

  test('times fall into every edge above them', () => {
    const metrics = createMetrics();
    metrics.time('http', { route: '/a' }, 200);
    metrics.time('http', { route: '/a' }, 700);
    const text = metrics.render([{ name: 'open', value: 2 }]);
    expect(text).toContain('tarq_http_ms_bucket{route="/a",le="100"} 0');
    expect(text).toContain('tarq_http_ms_bucket{route="/a",le="300"} 1');
    expect(text).toContain('tarq_http_ms_bucket{route="/a",le="1000"} 2');
    expect(text).toContain('tarq_http_ms_sum{route="/a"} 900');
    expect(text).toContain('tarq_open 2');
  });
});
