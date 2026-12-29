import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { MODES } from './model.js';
import { assertPossible, setupFor } from './setup.js';
import { timeFactor } from '../turns/rules.js';
import { OVER, RUNNING } from './states.js';

const ID = /^dbt_[0-9a-f]{32}$/;
/** Time for an undo that was pressed at the last moment to arrive. */
const UNDO_SLACK_MS = 5000;
const OTHER_SIDE = { for: 'against', against: 'for' };
const missing = () => new AppError('NOT_FOUND', "We couldn't find that debate.");
const invalid = (field, issue, message) => new AppError('VALIDATION_ERROR', message, { details: [{ field, issue }] });

/**
 * Debates from setup to the end (PRD 8, 13). Every method takes the person first and finds only what is theirs.
 * @param {{db: any, debates: ReturnType<typeof import('./repository.js').createDebateRepository>, lifecycle: ReturnType<typeof import('./lifecycle.js').createLifecycle>, topics: any, quotas: any, idempotency: any, limits: any, voices: string[], switches: any, spend: any, hooks: {started: (debate: any, requestId: string, session: any) => Promise<void>, resumed: (debate: any) => object, afterResume: (debate: any, requestId: string, session: any) => Promise<void>, scoresChanged: (userId: any) => Promise<any>}}} dependencies `hooks` let a mode do its part in the same transaction.
 */
export function createDebateService(dependencies) {
  const { db, debates, lifecycle, topics, quotas, idempotency, limits, voices, hooks, switches, spend } = dependencies;
  const { lifecycle: rules } = limits;
  const undoMs = rules.undo_seconds * 1000;

  async function own(userId, id, version) {
    const debate = ID.test(id) ? await debates.find(userId, id) : null;
    if (!debate) throw missing();
    if (version !== undefined && debate.version !== version) throw lifecycle.conflict();
    return debate;
  }

  /** Save a new draft once per key. */
  async function addDraft(user, { scope, key, body, fields, requestId }) {
    const id = newResourceId('dbt');
    let created = null;
    const { resourceId, replayed } = await idempotency.once({
      scope: `${user._id}:${scope}`,
      key,
      body,
      resourceId: id,
      create: async (session) => {
        const row = await fields(id);
        created = await debates.create(
          {
            ...row,
            _id: id,
            user_id: user._id,
            attempt_group_id: row.attempt_group_id ?? id,
            last_activity_at: new Date(),
          },
          session,
        );
        await debates.addEvent(
          { debate_id: id, type: 'created', to: 'draft', actor: 'user', reason: scope, request_id: requestId },
          session,
        );
      },
    });
    return replayed || !created ? own(user._id, resourceId) : created;
  }

  async function assertRoomForDraft(userId) {
    if ((await debates.count(userId, 'draft')) >= rules.max_drafts) {
      throw new AppError('QUOTA_EXCEEDED', 'You have many debates waiting to start. Delete one first.');
    }
  }

  const simple =
    (to, reason, changes) =>
    async (userId, id, { version }, requestId) => {
      const debate = await own(userId, id, version);
      return lifecycle.transition(debate, { to, actor: 'user', reason, requestId, changes });
    };

  return {
    own,
    /** @param {any} user @param {any} body @param {unknown} key @param {string} requestId */
    async create(user, body, key, requestId) {
      return addDraft(user, {
        scope: 'create',
        key,
        body,
        requestId,
        fields: async () => {
          await assertRoomForDraft(user._id);
          const debate = { ...body, topic: await topics.snapshot(user, body.topic, body.language) };
          assertPossible(debate, voices);
          return debate;
        },
      });
    },

    /** @param {any} userId @param {string} id */
    get: (userId, id) => own(userId, id),

    /** SETUP-04: only a draft can change. @param {any} user @param {string} id @param {any} body */
    async update(user, id, { version, topic, ...changes }) {
      const debate = await own(user._id, id, version);
      if (debate.status !== 'draft') throw lifecycle.conflict();
      const language = changes.language ?? debate.language;
      const again = topic ?? (changes.language && debate.topic.topic_id ? { topic_id: debate.topic.topic_id } : null);
      const next = { ...changes, ...(again ? { topic: await topics.snapshot(user, again, language) } : {}) };
      assertPossible({ ...debate, ...next }, voices);
      const saved = await debates.changeDraft(user._id, id, version, { ...next, last_activity_at: new Date() });
      if (!saved) throw lifecycle.conflict();
      return saved;
    },

    /**
     * COST-01 and LIFE-03. The quota, the state and the key are one transaction: all of them happen or none.
     * @param {any} user @param {string} id @param {{version: number}} body @param {unknown} key @param {string} requestId
     */
    async start(user, id, body, key, requestId) {
      const debate = await own(user._id, id);
      await switches.fresh();
      switches.assertMode(debate.mode);
      // Asked twice with the same key, it has started already and is not new.
      if (debate.status === 'draft') await spend.assertRoom();
      const day = await quotas.prepare(user._id);
      let started = null;
      const { replayed } = await lifecycle.onlyOneActive(user._id, () =>
        idempotency.once({
          scope: `${user._id}:start`,
          key,
          body: { ...body, debate_id: id },
          resourceId: id,
          create: async (session) => {
            // Read again: this may be a retry after a conflict.
            const current = await own(user._id, id, body.version);
            if (current.status !== 'draft') throw lifecycle.conflict();
            const paused = await debates.newestOf(user._id, ['paused']);
            if (paused && (await debates.count(user._id, 'paused')) >= rules.max_paused) {
              throw new AppError(
                'ACTIVE_DEBATE_EXISTS',
                `You have ${rules.max_paused} paused debates. Finish or discard one first.`,
                { details: [{ field: 'debate_id', issue: paused._id }] },
              );
            }
            started = await lifecycle.transition(
              current,
              {
                to: 'active',
                actor: 'user',
                reason: 'started',
                requestId,
                changes: { quota_day: day, time_factor: timeFactor(user) },
              },
              session,
            );
            await quotas.reserve(user._id, current.mode, { day, session });
            await hooks.started(started, requestId, session);
          },
        }),
      );
      return replayed || !started ? own(user._id, id) : started;
    },

    pause: simple('paused', 'user_paused'),
    cancel: simple('cancelled', 'user_cancelled', { end_reason: 'user_cancelled' }),

    /** @param {any} userId @param {string} id @param {{version: number}} body @param {string} requestId */
    async resume(userId, id, { version }, requestId) {
      const debate = await own(userId, id, version);
      if (debate.status !== 'paused') throw lifecycle.conflict();
      const move = { to: 'active', actor: 'user', reason: 'resumed', requestId, changes: hooks.resumed(debate) };
      return lifecycle.onlyOneActive(userId, () =>
        inTransaction(db, async (session) => {
          const active = await lifecycle.transition(debate, move, session);
          await hooks.afterResume(active, requestId, session);
          return active;
        }),
      );
    },

    /**
     * The same debate once more. The other side is always argued alone, and it is a debate of its own (PRD 23.3).
     * @param {any} user @param {string} id @param {{switch_side: boolean}} body @param {unknown} key @param {string} requestId
     */
    async repeat(user, id, body, key, requestId) {
      const before = await own(user._id, id);
      if (!OVER.includes(before.status)) throw lifecycle.conflict();
      if (body.switch_side && !OTHER_SIDE[before.user_position]) {
        throw invalid('switch_side', 'no_side', 'This debate had no side to switch.');
      }
      return addDraft(user, {
        scope: 'repeat',
        key,
        body: { ...body, debate_id: id },
        requestId,
        fields: async () => {
          await assertRoomForDraft(user._id);
          const { mode, topic, user_position: side, difficulty, language, input_mode: input, config } = before;
          const same = { topic, difficulty, language, input_mode: input };
          const keep = { keep_audio: user.settings.privacy.keep_audio };
          if (body.switch_side) {
            const alone = { mode: 'solo', config: { length_minutes: limits.solo.default_minutes } };
            return { ...same, ...keep, ...alone, user_position: OTHER_SIDE[side], switched_from: id };
          }
          return {
            ...same,
            ...keep,
            mode,
            user_position: side,
            config,
            attempt_group_id: before.attempt_group_id,
            attempt_number: (await debates.attempts(user._id, before.attempt_group_id)) + 1,
          };
        },
      });
    },

    /** HIST-04. Hidden at once. What was said is removed when the time to undo is over. @param {any} userId @param {string} id */
    async remove(userId, id) {
      await own(userId, id);
      const now = new Date();
      const hidden = await debates.hide(userId, id, [...RUNNING], now);
      if (!hidden) throw new AppError('DEBATE_STATE_CONFLICT', 'End this debate before you delete it.');
      if (hidden.score_summary) await hooks.scoresChanged(userId);
      return { id, undo_until: new Date(now.getTime() + undoMs).toISOString() };
    },
    /** @param {any} userId @param {string} id */
    async restore(userId, id) {
      const since = new Date(Date.now() - undoMs - UNDO_SLACK_MS);
      const debate = ID.test(id) ? await debates.unhide(userId, id, since) : null;
      if (!debate) throw missing();
      if (debate.score_summary) await hooks.scoresChanged(userId);
      return debate;
    },

    /** SETUP-01. @param {any} user */
    async setup(user) {
      const last = await Promise.all(MODES.map(async (mode) => [mode, await debates.lastOfMode(user._id, mode)]));
      const { stage } = await spend.today();
      const now = {
        reasonFor: (mode) => switches.reasonFor(mode) ?? (stage === 'full' ? 'full' : null),
        isSaving: stage === 'saving' || stage === 'full',
      };
      return {
        modes: setupFor(user, Object.fromEntries(last), limits, now),
        voices: switches.voicesAreOn(),
        custom_topics: switches.isOn('custom_topics'),
      };
    },
  };
}
