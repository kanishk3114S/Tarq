import { SIGNALS } from './signals.js';

const HOUR_MS = 60 * 60 * 1000;
const MINUTE_MS = 60_000;
const OPEN = 'alerts:open';

/** Which counts make which share. */
const SHARES = {
  core_api_failing: { bad: SIGNALS.broken, all: [SIGNALS.requests] },
  turns_failing: { bad: SIGNALS.turnsFailed, all: [SIGNALS.turnsFailed, SIGNALS.turnsDone] },
  evaluations_failing: { bad: SIGNALS.reportsFailed, all: [SIGNALS.reportsFailed, SIGNALS.reportsDone] },
  codes_not_delivered: { bad: SIGNALS.codesFailed, all: [SIGNALS.codesFailed, SIGNALS.codesSent] },
};

/**
 * @param {{key: string, over: number}[]} rules @param {Record<string, number | null>} values `null`: too little to say anything.
 * @returns {string[]} The keys of the rules that fire.
 */
export const firing = (rules, values) =>
  rules.filter(({ key, over }) => values[key] !== null && values[key] > over).map(({ key }) => key);

/**
 * PRD 55. Once a minute the worker looks at every rule. An alert is told once, again only after a while, and once more
 * when it is over. It goes to the log and, where ALERT_EMAIL is set, to that address. It holds numbers, never a person.
 * @param {{signals: any, redis: import('ioredis').Redis, queues: any, spend: any, dataRequests: any, versions: any, mailer: any, rules: any, to: string | null, logger: import('pino').Logger, now?: () => number}} dependencies
 */
export function createAlerts(dependencies) {
  const {
    signals,
    redis,
    queues,
    spend,
    dataRequests,
    versions,
    mailer,
    rules,
    to,
    logger,
    now = Date.now,
  } = dependencies;

  /** One query for each window, however many rules share it. */
  async function counts() {
    const windows = [...new Set(rules.rules.flatMap(({ window_minutes: minutes }) => minutes ?? []))];
    return new Map(await Promise.all(windows.map(async (minutes) => [minutes, await signals.over(minutes)])));
  }
  async function oldestTurnSeconds() {
    const [oldest] = await queues.turn.getJobs(['waiting', 'prioritized'], 0, 0, true);
    return oldest ? (now() - (oldest.timestamp + (oldest.delay ?? 0))) / 1000 : 0;
  }

  /** What every rule is about, measured now. @returns {Promise<Record<string, number | null>>} */
  async function measure() {
    const [byWindow, waited, { ratio }, due, shift] = await Promise.all([
      counts(),
      oldestTurnSeconds(),
      spend.today(),
      dataRequests.oldestOpenDeletion(),
      versions.meanShift(),
    ]);
    const share = ({ key, window_minutes: minutes, at_least: least }) => {
      const { bad, all } = SHARES[key];
      const found = byWindow.get(minutes);
      const total = all.reduce((sum, name) => sum + (found[name] ?? 0), 0);
      return total < least ? null : (found[bad] ?? 0) / total;
    };
    const direct = {
      turn_queue_is_late: waited,
      spend_is_high: ratio,
      spend_is_nearly_used_up: ratio,
      calibration_drift: shift,
      deletion_stuck: due ? Math.max(0, now() - due.getTime()) / HOUR_MS : 0,
    };
    return Object.fromEntries(
      rules.rules.map((rule) => {
        if (SHARES[rule.key]) return [rule.key, share(rule)];
        if (rule.key === 'token_reuse') return [rule.key, byWindow.get(rule.window_minutes)[SIGNALS.tokenReuse] ?? 0];
        return [rule.key, direct[rule.key]];
      }),
    );
  }

  async function tell(rule, value, state, requestId) {
    const { key, over, unit, urgency } = rule;
    const facts = { alert: key, value: value === null ? null : Math.round(value * 1000) / 1000, over, unit, urgency };
    logger[state === 'open' ? 'error' : 'info']({ event: `alert.${state}`, request_id: requestId, ...facts });
    if (to) await mailer.notify({ to, template: 'alert', data: { ...facts, state } }, requestId);
  }

  return {
    measure,
    /** @param {string} requestId @param {Record<string, number | null>} [values] A drill passes its own numbers. */
    async check(requestId, values) {
      const seen = values ?? (await measure());
      const fires = new Set(firing(rules.rules, seen));
      const open = await redis.hgetall(OPEN);
      for (const rule of rules.rules) {
        const told = open[rule.key] && Number(open[rule.key]);
        if (fires.has(rule.key)) {
          if (told && now() - told < rules.remind_after_minutes[rule.urgency] * MINUTE_MS) continue;
          await redis.hset(OPEN, rule.key, now());
          await tell(rule, seen[rule.key], 'open', requestId);
        } else if (told) {
          await redis.hdel(OPEN, rule.key);
          await tell(rule, seen[rule.key], 'over', requestId);
        }
      }
      return [...fires];
    },
    /** The ones open now, for the metrics. */
    open: async () => Object.keys(await redis.hgetall(OPEN)),
  };
}
