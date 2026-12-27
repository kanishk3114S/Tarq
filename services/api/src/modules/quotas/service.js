import { AppError } from '../../platform/errors.js';
import { KINDS } from './repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOTHING_LEFT = {
  solo: 'You have used your SOLO debates for today.',
  duo: 'You have used your DUO debates for today.',
  group: 'You have used your GROUP debates for today.',
  topic_checks: 'You have used your topic checks for today. Pick one from the list.',
  repairs: 'You have used your repairs for today.',
};

/**
 * What a person can still do today (PRD 56.3). The day is the UTC day for everybody, so changing the time zone cannot
 * buy a second one. Clients show `resets_at` in local time.
 * @param {{quotas: ReturnType<typeof import('./repository.js').createQuotaRepository>, daily: Record<string, number>, now?: () => number}} dependencies
 */
export function createQuotas({ quotas, daily, now = Date.now }) {
  const today = () => new Date(now()).toISOString().slice(0, 10);
  const resetsAt = (day) => new Date(Date.parse(day) + DAY_MS);
  return {
    /** Call before the transaction that reserves. @param {any} userId */
    async prepare(userId) {
      const day = today();
      await quotas.open(userId, day);
      return day;
    },
    /**
     * COST-01. @returns {Promise<string>} The day it was taken from, for giving it back.
     * @param {any} userId @param {string} kind @param {{day?: string, session?: import('mongoose').ClientSession}} [options]
     */
    async reserve(userId, kind, { day, session } = {}) {
      const from = day ?? (await this.prepare(userId));
      if (!(await quotas.take(userId, from, kind, daily[kind], session))) {
        const wait = Math.max(1, Math.ceil((resetsAt(from).getTime() - now()) / 1000));
        throw new AppError('QUOTA_EXCEEDED', NOTHING_LEFT[kind], { retryAfter: wait });
      }
      return from;
    },
    /** @param {any} userId @param {string} kind @param {string} day @param {import('mongoose').ClientSession} [session] */
    release: (userId, kind, day, session) => quotas.giveBack(userId, day, kind, session),
    /** @param {any} userId */
    async today(userId) {
      const day = today();
      const row = await quotas.find(userId, day);
      const items = KINDS.map((kind) => {
        const used = row?.counts[kind] ?? 0;
        return [kind, { limit: daily[kind], used, left: Math.max(0, daily[kind] - used) }];
      });
      return { day, resets_at: resetsAt(day).toISOString(), ...Object.fromEntries(items) };
    },
    erase: quotas.erase,
  };
}
