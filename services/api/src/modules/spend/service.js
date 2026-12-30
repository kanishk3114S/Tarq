import { AppError } from '../../platform/errors.js';

const CACHE_MS = 15_000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MICROS = 1_000_000;
const PERCENTILES = [50, 90, 99];

/** Days and months of the bill are counted in UTC, as providers do. */
const dayStart = (at) => new Date(Math.floor(at / DAY_MS) * DAY_MS);
const monthStart = (at) => new Date(`${new Date(at).toISOString().slice(0, 7)}-01T00:00:00.000Z`);

/**
 * PRD 56.3. What was spent, and what follows from it: 70% is an alert, 90% saves on voices, and at 100% nobody starts
 * anything new while everything that runs may finish.
 * @param {{usage: any, switches: any, product: any, now?: () => number}} dependencies
 */
export function createSpend({ usage, switches, product, now = Date.now }) {
  const { inr_per_usd: rate, checked_on: pricesCheckedOn } = product.prices;
  const { alert_ratio: alertAt, degrade_ratio: degradeAt } = product.budgets;
  const inr = (micros) => Math.round((micros / MICROS) * rate * 100) / 100;
  let last = { day: 0, order: 0, until: 0, micros: 0 };
  let reading = null;
  let order = 0;

  /** Many who ask at once share one question to the database. `isFresh` never takes an answer that was asked for earlier. */
  async function microsToday(isFresh) {
    const day = dayStart(now()).getTime();
    if (!isFresh && last.day === day && now() < last.until) return last.micros;
    if (isFresh || reading?.day !== day) reading = { day, order: (order += 1), total: usage.total(new Date(day)) };
    const own = reading;
    try {
      const { micros } = await own.total;
      // An older question may be answered after a newer one.
      if (own.order > last.order) last = { day, order: own.order, until: now() + CACHE_MS, micros };
      return micros;
    } finally {
      if (reading === own) reading = null;
    }
  }

  async function today({ isFresh = false } = {}) {
    const micros = await microsToday(isFresh);
    await switches.fresh();
    const cap = switches.cap('global_daily_cap_inr');
    const spent = inr(micros);
    const ratio = cap === null ? 0 : cap === 0 ? 1 : spent / cap;
    const stage = ratio >= 1 ? 'full' : ratio >= degradeAt ? 'saving' : ratio >= alertAt ? 'alert' : 'normal';
    return { spent, cap, ratio, stage };
  }

  async function part(since) {
    const [total, providers, modes, people] = await Promise.all([
      usage.total(since),
      usage.byProvider(since),
      usage.byMode(since),
      usage.perPerson(since),
    ]);
    const at = (share) => people[Math.max(0, Math.ceil((share / 100) * people.length) - 1)] ?? 0;
    const row = ({ micros, calls, unpriced }) => ({ cost_inr: inr(micros), calls, unpriced });
    return {
      total: row(total),
      providers: providers.map((item) => ({ provider: item._id ?? 'unknown', ...row(item) })),
      modes: modes.map((item) => ({ mode: item._id ?? 'other', ...row(item) })),
      people: {
        count: people.length,
        percentiles: PERCENTILES.map((share) => ({ share, cost_inr: inr(at(share)) })),
        highest_inr: inr(people.at(-1) ?? 0),
      },
    };
  }

  return {
    today: () => today(),
    /** Before anything new. What runs already is never stopped by this. */
    async assertRoom() {
      if ((await today()).stage !== 'full') return;
      throw new AppError(
        'CAPACITY_REACHED',
        'TARQ has used what it can spend today. New debates open again tomorrow.',
        {
          details: [{ field: 'service', issue: 'spend_full' }],
        },
      );
    },
    /** From 90% on. */
    isSaving: async () => ['saving', 'full'].includes((await today()).stage),
    /** The most one debate may cost. Calls without a known price cannot count. @param {string} debateId */
    async debateIsFull(debateId) {
      await switches.fresh();
      const ceiling = switches.cap('per_debate_ceiling_inr');
      return ceiling !== null && inr(await usage.ofDebate(debateId)) >= ceiling;
    },
    async report() {
      const { cap, ratio, stage } = await today({ isFresh: true });
      const [day, month] = await Promise.all([part(dayStart(now())), part(monthStart(now()))]);
      return {
        today: day,
        month,
        caps: { per_debate_ceiling_inr: switches.cap('per_debate_ceiling_inr'), global_daily_cap_inr: cap },
        stage,
        used_ratio: Math.round(ratio * 1000) / 1000,
        rules: { alert_ratio: alertAt, degrade_ratio: degradeAt },
        inr_per_usd: rate,
        prices_checked_on: pricesCheckedOn,
      };
    },
  };
}
