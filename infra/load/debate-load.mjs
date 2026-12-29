/**
 * PRD 54.3: a hundred debates at the same time, with stand-in models that are as slow as real ones, and twice in the
 * middle of it every event stream is cut at once. Nothing may be lost or happen twice. Free: no provider is called.
 * Usage: npm run load:test [-- --people=100 --apis=2 --save]
 */
import { writeFileSync } from 'node:fs';
import { cpus, totalmem, freemem } from 'node:os';
import { Redis } from 'ioredis';
import { createContainer } from '../../services/api/src/container.js';
import { loadConfig } from '../../services/api/src/platform/config.js';
import { createLogger } from '../../services/api/src/platform/logger.js';
import { loadProductConfig } from '../../services/api/src/platform/product-config.js';
import { serviceEnv } from '../scripts/env.mjs';
import { createPerson, pause } from './person.mjs';
import { startStack } from './stack.mjs';

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
const PEOPLE = Number(option('people') ?? 100);
const APIS = Number(option('apis') ?? 1);
const SAVE = process.argv.includes('--save');
/** Half DUO, three in ten GROUP, the rest SOLO: the two that keep the models busy weigh most. */
const modeOf = (index) => ['duo', 'group', 'duo', 'solo', 'duo', 'group', 'duo', 'solo', 'duo', 'group'][index % 10];
/** Seconds between an answer and the next turn. Real people read and then speak for a minute: `--think=2` is far harder. */
const THINK = Number(option('think') ?? 6);
const think = () => (THINK + Math.random() * THINK) * 1000;
/** For so long after a storm everybody asks at once. It is measured, but apart from ordinary traffic. */
const STORM_MS = 4000;
const RAMP_MS = 8000;
const say = (text) => process.stdout.write(`${text}\n`);

let calmFrom = 0;
const numbers = { storm: [], read: [], write: [], connect: [], delivery: [], statuses: {}, slow: {}, slow_writes: {} };
const status = (code) => (numbers.statuses[code] = (numbers.statuses[code] ?? 0) + 1);
const measure = {
  request: (kind, ms, code, name) => {
    const isCalm = Date.now() >= calmFrom;
    numbers[isCalm ? kind : 'storm'].push(ms);
    if (isCalm && kind === 'write' && ms > 500) numbers.slow_writes[name] = (numbers.slow_writes[name] ?? 0) + 1;
    status(code);
  },
  connect: (ms, code) => (numbers.connect.push(ms), status(code)),
  delivery: (ms, event) => {
    numbers.delivery.push(Math.max(0, ms));
    if (ms > 300) numbers.slow[event] = (numbers.slow[event] ?? 0) + 1;
  },
};
const at = (values, share) => {
  const sorted = values.toSorted((a, b) => a - b);
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1)] ?? 0);
};
/** Compares two ids of a Redis stream. */
const isAfter = (id, other) => {
  const [ms, number] = id.split('-').map(Number);
  const [otherMs = 0, otherNumber = 0] = other.split('-').map(Number);
  return ms > otherMs || (ms === otherMs && number > otherNumber);
};
const summary = (values) => ({
  count: values.length,
  p50: at(values, 0.5),
  p95: at(values, 0.95),
  p99: at(values, 0.99),
});

const stack = await startStack({ LLM_FAKE_DELAY_MS: '120' }, APIS);
const container = await createContainer({
  config: loadConfig(serviceEnv('node', stack.env)),
  product: loadProductConfig(),
  logger: createLogger({ service: 'load', level: 'silent' }),
});
const redis = new Redis(stack.env.REDIS_URL);
let failed = false;
try {
  const now = new Date();
  const people = [];
  const topic = await container.db.collection('topics').findOne({ status: 'active' });
  for (let index = 0; index < PEOPLE; index += 1) {
    const name = `load_${index}`;
    const user = await container.db.model('User').create({
      ...{ email: `${name}@example.test`, name, display_name: name, username: name },
      ...{ email_verified_at: now, adult_confirmed_at: now },
    });
    const visit = {
      ip: `10.0.${Math.floor(index / 250)}.${(index % 250) + 1}`,
      userAgent: 'load',
      requestId: 'req_load',
    };
    const { accessToken: token } = await container.auth.sessions.start(user, visit, { isNew: true });
    const web = stack.env.WEB_ORIGIN;
    people.push(
      createPerson({ origins: stack.origins, web, token, topicId: topic._id, mode: modeOf(index), measure, think }),
    );
  }

  const startedAt = Date.now();
  const peak = {};
  const watch = setInterval(async () => {
    for (const [name, mb] of Object.entries(await stack.memory())) peak[name] = Math.max(peak[name] ?? 0, mb);
  }, 5000);
  let queueWorst = 0;
  const queueWatch = setInterval(async () => {
    const [oldest] = await container.queues.turn.getJobs(['waiting', 'prioritized'], 0, 0, true);
    if (oldest) queueWorst = Math.max(queueWorst, Date.now() - oldest.timestamp);
  }, 500);

  await Promise.all(people.map((person, index) => pause((index / PEOPLE) * RAMP_MS).then(() => person.begin())));
  const live = await container.db.collection('debates').countDocuments({ status: 'active' });
  say(`${live} debates are live after ${Date.now() - startedAt} ms.`);
  let storms = 0;
  const playing = Promise.allSettled(people.map((person) => person.play(() => storms === 2)));
  for (const wait of [8000, 8000]) {
    await pause(wait);
    calmFrom = Date.now() + STORM_MS;
    await Promise.all(people.map((person) => person.cut()));
    storms += 1;
  }
  const results = await playing;
  clearInterval(watch);
  clearInterval(queueWatch);

  // Everything that Redis holds has to have arrived exactly once, and everything said is stored exactly once.
  const problems = results.flatMap(({ reason }) => (reason ? [reason.message] : []));
  const count = {
    lost: 0,
    twice: 0,
    out_of_order: 0,
    turns_missing: 0,
    turns_twice: 0,
    answers_failed: 0,
    paid_twice: 0,
  };
  for (const { state } of people) {
    if (!state.id) continue;
    const covered = (id) => state.full.some(({ after, upTo }) => isAfter(id, after) && !isAfter(id, upTo));
    const stored = (await redis.xrange(`events:${state.id}`, '-', '+')).map(([id]) => id).filter((id) => !covered(id));
    const seen = new Set(state.ids);
    count.lost += stored.filter((id) => !seen.has(id)).length;
    count.twice += state.ids.length - seen.size;
    count.out_of_order += state.ids.filter((id, index) => index && !isAfter(id, state.ids[index - 1])).length;
    // Starting over is only right when there was no event yet to go on from.
    if (state.full.slice(1).some(({ after }) => after !== '0-0')) problems.push('A stream did not go on where it was');
    const turns = await container.db.collection('debate_turns').find({ debate_id: state.id }).toArray();
    const own = turns.filter(({ participant }) => participant === 'user').length;
    count.turns_missing += Math.max(0, state.sent - own);
    count.turns_twice += Math.max(0, own - state.sent);
    count.answers_failed += turns.filter(({ state: is }) => is === 'failed').length;
    const paid = await container.db
      .collection('usage_events')
      .countDocuments({ debate_id: state.id, purpose: 'opponent' });
    count.paid_twice += state.mode === 'duo' ? Math.max(0, paid - 6) : 0;
  }
  const requests = numbers.read.length + numbers.write.length + numbers.storm.length;
  const bad = Object.entries(numbers.statuses).filter(([code]) => Number(code) >= 400);
  const report = {
    people: PEOPLE,
    api_processes: APIS,
    seconds_between_turns: `${THINK} to ${THINK * 2}`,
    live_at_once: live,
    seconds: Math.round((Date.now() - startedAt) / 1000),
    requests_per_second: Math.round(requests / ((Date.now() - startedAt) / 1000)),
    reads_ms: summary(numbers.read),
    writes_ms: summary(numbers.write),
    slow_writes: numbers.slow_writes,
    after_a_storm_ms: summary(numbers.storm),
    event_delivery_ms: summary(numbers.delivery),
    slow_events: numbers.slow,
    reconnect_ms: summary(numbers.connect),
    oldest_turn_job_ms: queueWorst,
    failed_requests: Object.fromEntries(bad),
    finished: results.filter(({ status: is }) => is === 'fulfilled').length,
    ...count,
    peak_memory_mb: peak,
    computer: {
      cores: cpus().length,
      memory_mb: Math.round(totalmem() / 2 ** 20),
      free_mb: Math.round(freemem() / 2 ** 20),
    },
  };
  const limits = [
    ['every debate finished', report.finished === PEOPLE],
    ['all live at the same time', live === PEOPLE],
    ['reads p95 at most 300 ms', report.reads_ms.p95 <= 300],
    ['writes p95 at most 500 ms', report.writes_ms.p95 <= 500],
    ['events p95 at most 300 ms', report.event_delivery_ms.p95 <= 300],
    ['no failed request', bad.length === 0],
    ['nothing lost, nothing twice', Object.values(count).every((value) => value === 0)],
  ];
  say(JSON.stringify(report, null, 2));
  for (const problem of new Set(problems)) say(`problem: ${problem}`);
  for (const [name, isMet] of limits) say(`${isMet ? 'ok    ' : 'FAILED'} ${name}`);
  if (stack.errors.length) say(`From the services:\n${[...new Set(stack.errors)].slice(0, 5).join('\n')}`);
  failed = problems.length > 0 || limits.some(([, isMet]) => !isMet);
  if (SAVE) {
    const file = new URL('../../docs/phase-reports/load-test-phase-8.json', import.meta.url);
    writeFileSync(file, `${JSON.stringify({ ...report, limits: Object.fromEntries(limits) }, null, 2)}\n`);
  }
} finally {
  redis.disconnect();
  await container.close();
  await stack.stop();
}
process.exit(failed ? 1 : 0);
