import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createDashboard } from '../src/modules/dashboard/service.js';
import { assertContract } from '../src/platform/contracts.js';
import { DUO, GROUP, SOLO, debating } from './debate-people.js';
import { silent } from './helpers.js';
import { startAccounts } from './people.js';

let app;
let steps;
beforeAll(async () => {
  app = await startAccounts(15, {
    limits: { otp_per_ip_hour: 10_000 },
    lifecycle: { available_modes: ['solo', 'duo', 'group'] },
  });
  steps = debating(app);
});
afterAll(() => app.stop());
const open = async (person) => {
  const { status, data } = await person.get('/dashboard');
  expect(status).toBe(200);
  assertContract('dashboard', data);
  // A block that failed still answers 200, so look at each of them.
  expect(Object.entries(data).filter(([, { ok }]) => !ok)).toEqual([]);
  return data;
};

describe('the dashboard (DASH-01 to DASH-03)', () => {
  test('for somebody new has nothing invented in it', async () => {
    const data = await open(await app.person());
    expect(data.resume).toEqual({ ok: true, data: null });
    expect(data.next_action.data.kind).toBe('first_debate');
    expect(data.recent.data).toEqual([]);
    expect(data.skills.data).toEqual({ scored_debates: 0, needed: 3, strongest: null, weakest: null });
    expect(data.scores.data.solo).toEqual({ latest: null, best: null });
  });

  test('names the next thing to do, in the order of PRD 20', async () => {
    const person = await app.person();
    const next = async () => {
      const { skill, ...action } = (await open(person)).next_action.data;
      expect(skill).toBeNull();
      return action;
    };
    const draft = await steps.draft(person);
    expect(await next()).toEqual({ kind: 'finish_setup', mode: 'solo', debate_id: draft.id });
    const { data: running } = await steps.act(person, 'start', draft);
    expect(await next()).toEqual({ kind: 'continue_debate', mode: 'solo', debate_id: draft.id });
    expect((await open(person)).resume.data.id).toBe(draft.id);
    await steps.act(person, 'end', running);
    expect(await next()).toEqual({ kind: 'try_mode', mode: 'duo', debate_id: null });
    for (const setup of [DUO, GROUP]) await steps.act(person, 'end', await steps.running(person, setup));
    expect(await next()).toEqual({ kind: 'daily_challenge', mode: null, debate_id: null });
  });

  test('shows the latest and the best score of each mode, and only five recent debates', async () => {
    const person = await app.person();
    for (const total of [40, 90, 60, 55, 20, 65]) {
      const { id } = await steps.draft(person, SOLO);
      const at = new Date();
      await steps.force(id, { status: 'completed', completed_at: at, score_summary: { total, label: 'Fair' } });
    }
    const data = await open(person);
    expect(data.scores.data).toMatchObject({ solo: { latest: 65, best: 90 }, duo: { latest: null, best: null } });
    expect(data.recent.data).toHaveLength(5);
    expect(data.skills.data.scored_debates).toBe(6);
  });

  test('shows nobody the debates of another person', async () => {
    const [owner, other] = [await app.person(), await app.person()];
    await steps.running(owner);
    expect((await open(other)).recent.data).toEqual([]);
    expect((await app.browser().get('/dashboard')).status).toBe(401);
  });

  test('one part that fails leaves the others standing', async () => {
    const broken = { list: async () => Promise.reject(new Error('no connection')) };
    const fine = { newestOf: async () => null, history: async () => [], modesTried: async () => [] };
    const nothing = { topic: null, debate_id: null, streak: null };
    const dashboard = createDashboard({
      debates: { ...fine, ...broken },
      evaluations: { newestReady: async () => [], unopened: async () => null },
      repairs: {},
      progress: { skills: async () => ({ strongest: null, weakest: null }) },
      practice: { today: async () => nothing },
      setup: async () => ({ modes: {} }),
      needed: 3,
      modes: [],
      logger: silent,
    });
    const data = await dashboard({ _id: 'x' }, 'req_test');
    expect(data.recent).toEqual({ ok: false, data: null });
    expect(data.next_action.ok).toBe(false);
    expect([data.resume.ok, data.skills.ok, data.scores.ok, data.quick_start.ok]).toEqual([true, true, true, true]);
  });

  test('answers 95 of 100 times within 300 ms for somebody with 500 debates (PERF-06)', async () => {
    const person = await app.person();
    const { id } = await steps.draft(person);
    const copy = await app.db.collection('debates').findOne({ _id: id });
    const rows = Array.from({ length: 500 }, (_, i) => ({
      ...copy,
      _id: `dbt_${crypto.randomUUID().replaceAll('-', '')}`,
      status: 'completed',
      created_at: new Date(Date.now() - i * 60_000),
      score_summary: { total: i % 100, label: 'Fair' },
    }));
    await app.db.collection('debates').insertMany(rows);
    const times = [];
    for (let i = 0; i < 40; i += 1) {
      const start = performance.now();
      await person.get('/dashboard');
      times.push(performance.now() - start);
    }
    const p95 = times.toSorted((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1];
    process.stdout.write(`dashboard p95 ${Math.round(p95)} ms\n`);
    expect(p95).toBeLessThanOrEqual(300);
  });
});
