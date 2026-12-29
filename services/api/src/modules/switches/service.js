import mongoose from 'mongoose';
import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';

const CACHE_MS = 30_000;
/** After a read that failed: soon again, with what we knew until then. */
const RETRY_MS = 5000;
export const FEATURES = ['tts', 'custom_topics', 'registrations', 'mode_solo', 'mode_duo', 'mode_group'];
export const CAPS = ['per_debate_ceiling_inr', 'global_daily_cap_inr'];
const PROVIDER = 'provider_';

/** Which slots a call to Python spends money on. Playback and forgetting need nobody outside. */
const SLOTS_OF = {
  '/internal/v1/duo/open': ['opponent'],
  '/internal/v1/duo/turn': ['opponent'],
  '/internal/v1/group/next': ['group_agent'],
  '/internal/v1/evaluate': ['judge', 'report_writer'],
  '/internal/v1/fairness': ['judge'],
  '/internal/v1/repair': ['judge'],
  '/internal/v1/topic/check': ['classifier'],
  '/internal/v1/transcribe': ['stt'],
};
const PATHS_OF = {
  solo: ['/internal/v1/evaluate'],
  duo: ['/internal/v1/duo/open', '/internal/v1/evaluate'],
  group: ['/internal/v1/group/next', '/internal/v1/evaluate'],
};

const schema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    /** true or false for a switch, rupees or null (no cap) for a limit. */
    value: { type: mongoose.Schema.Types.Mixed },
    updated_by: { type: mongoose.Schema.Types.ObjectId, required: true },
    updated_at: { type: Date, required: true },
  },
  { collection: 'feature_flags', versionKey: false, strict: 'throw', minimize: false },
);

const paused = (code, issue, message) => new AppError(code, message, { details: [{ field: 'service', issue }] });

/**
 * PRD 26 "Switches": turn something off without a deploy. A key nobody touched is on. Each process reads them at most
 * every 30 seconds, so a change is everywhere within that time.
 * @param {{db: import('mongoose').Connection, audit: any, product: any, logger: import('pino').Logger, now?: () => number}} dependencies
 */
export function createSwitches({ db, audit, product, logger, now = Date.now }) {
  const Flag = db.model('FeatureFlag', schema);
  const { providers, budgets, limits } = product;
  const open = limits.lifecycle.available_modes;
  const providerOf = (slot) => (providers.slots[slot] ?? providers[slot]).provider;
  const names = [...new Set([...Object.keys(providers.slots), 'stt', 'tts'].map(providerOf))].sort();
  const keys = [...FEATURES, ...names.map((name) => PROVIDER + name)];
  let known = new Map();
  let readAgainAt = 0;
  let reading = null;

  async function read() {
    try {
      known = new Map((await Flag.find().lean()).map((row) => [row._id, row]));
      readAgainAt = now() + CACHE_MS;
    } catch (error) {
      readAgainAt = now() + RETRY_MS;
      logger.warn({ event: 'switches.read_failed', err: error });
    }
  }
  async function fresh() {
    if (now() < readAgainAt) return;
    reading ??= read().finally(() => {
      reading = null;
    });
    await reading;
  }
  const isOn = (key) => known.get(key)?.value !== false;
  const slotIsOn = (slot) => isOn(PROVIDER + providerOf(slot));
  const cap = (name) => (known.has(name) ? known.get(name).value : budgets[name]);

  /** @param {any} actor @param {string} key @param {{value: any, before: any, reason: string}} change @param {string} requestId @param {import('mongoose').ClientSession} session */
  async function write(actor, key, { value, before, reason }, requestId, session) {
    const set = { value, updated_by: actor._id, updated_at: new Date(now()) };
    await Flag.updateOne({ _id: key }, { $set: set }, { upsert: true, session, runValidators: true });
    await audit.add(
      {
        actor_id: actor._id,
        action: CAPS.includes(key) ? 'spend.cap' : 'switch.set',
        target_type: 'feature_flag',
        target_id: key,
        before: { value: before },
        after: { value, reason },
        request_id: requestId,
      },
      session,
    );
  }
  const saved = async () => {
    readAgainAt = 0;
    await fresh();
  };

  return {
    model: Flag,
    fresh,
    isOn,
    cap,
    /** Looks like the list of open modes, and always tells the truth of this moment. */
    modes: { includes: (mode) => open.includes(mode) && isOn(`mode_${mode}`) },
    /** Why nobody can start this mode now, or null. @param {string} mode */
    reasonFor: (mode) => (!open.includes(mode) ? 'soon' : isOn(`mode_${mode}`) ? null : 'paused'),
    voicesAreOn: () => isOn('tts') && slotIsOn('tts'),
    assertMode(mode) {
      const name = mode.toUpperCase();
      if (!open.includes(mode)) throw new AppError('MODE_DISABLED', `${name} is coming soon. Your setup is saved.`);
      if (!isOn(`mode_${mode}`))
        throw paused('MODE_DISABLED', 'mode_paused', `${name} is taking a break. Your setup is saved.`);
      // Without these a debate would stop after its first words, and today's quota would be gone.
      for (const path of PATHS_OF[mode]) this.assertPath(path);
    },
    /** @param {string} key @param {string} message */
    assertOn(key, message) {
      if (!isOn(key)) throw paused('SERVICE_UNAVAILABLE', `${key}_paused`, message);
    },
    /** Nothing is asked of a provider that was switched off. @param {string} path */
    assertPath(path) {
      if ((SLOTS_OF[path] ?? []).every(slotIsOn)) return;
      throw new AppError('SERVICE_UNAVAILABLE', 'This is taking a short break. Try again in a while.', {
        retryable: true,
        details: [{ field: 'service', issue: 'provider_paused' }],
      });
    },

    async list() {
      await saved();
      return {
        switches: keys.map((key) => {
          const row = known.get(key);
          const uses = [...Object.keys(providers.slots), 'stt', 'tts'].filter((s) => PROVIDER + providerOf(s) === key);
          return { key, on: isOn(key), uses, updated_at: row?.updated_at.toISOString() ?? null };
        }),
        open_modes: ['solo', 'duo', 'group'].filter((mode) => open.includes(mode)),
      };
    },
    /** @param {any} actor @param {string} key @param {{on: boolean, reason: string}} body @param {string} requestId */
    async set(actor, key, { on, reason }, requestId) {
      if (!keys.includes(key)) throw new AppError('NOT_FOUND', "We couldn't find that switch.");
      await saved();
      if (isOn(key) !== on) {
        const change = { value: on, before: isOn(key), reason };
        await inTransaction(db, (session) => write(actor, key, change, requestId, session));
      }
      return this.list();
    },
    /** @param {any} actor @param {Record<string, any>} body @param {string} requestId */
    async setCaps(actor, { reason, ...caps }, requestId) {
      await saved();
      await inTransaction(db, async (session) => {
        for (const key of CAPS.filter((name) => caps[name] !== cap(name))) {
          await write(actor, key, { value: caps[key], before: cap(key), reason }, requestId, session);
        }
      });
      await saved();
    },
  };
}

/** The same client, but a provider that is off is never asked. @param {any} ai @param {ReturnType<typeof createSwitches>} switches */
export function guardedAi(ai, switches) {
  async function* stream(call) {
    await switches.fresh();
    switches.assertPath(call.path);
    yield* ai.stream(call);
  }
  return {
    ...ai,
    stream,
    async ask(call) {
      await switches.fresh();
      switches.assertPath(call.path);
      return ai.ask(call);
    },
  };
}
