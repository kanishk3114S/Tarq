import { AppError } from '../../platform/errors.js';

const BATCH = 200;
const MINUTE_MS = 60_000;
const UNDO_SLACK_MS = 10_000;

/**
 * LIFE-02: what nobody touches moves on by itself. Runs every minute in the worker.
 * @param {{debates: ReturnType<typeof import('./repository.js').createDebateRepository>, lifecycle: ReturnType<typeof import('./lifecycle.js').createLifecycle>, rules: any, logger: import('pino').Logger, now?: () => number, remove: (debate: any) => Promise<void>}} dependencies `remove` deletes one debate with everything that hangs on it.
 */
export function createSweeper({ debates, lifecycle, rules, logger, remove, now = Date.now }) {
  const RULES = [
    { from: 'draft', to: 'expired', after: rules.draft_expiry_hours * 60 * MINUTE_MS, end: 'draft_expired' },
    { from: 'paused', to: 'abandoned', after: rules.abandon_after_hours * 60 * MINUTE_MS, end: 'inactive' },
    // After `paused`, so a debate always waits its full time there.
    { from: 'active', to: 'paused', after: rules.pause_after_minutes * MINUTE_MS },
  ];
  /** @param {string} requestId */
  return async (requestId) => {
    const moved = {};
    for (const { from, to, after, end } of RULES) {
      for (const debate of await debates.idle(from, new Date(now() - after), BATCH)) {
        try {
          const changes = end ? { end_reason: end } : {};
          await lifecycle.transition(debate, { to, actor: 'system', reason: 'inactive', requestId, changes });
          moved[to] = (moved[to] ?? 0) + 1;
        } catch (error) {
          // Its owner came back at this very moment, which is the better outcome.
          if (!(error instanceof AppError && error.code === 'DEBATE_STATE_CONFLICT')) throw error;
        }
      }
    }
    const hidden = await debates.hidden(new Date(now() - rules.undo_seconds * 1000 - UNDO_SLACK_MS), BATCH);
    for (const debate of hidden) await remove(debate);
    if (hidden.length) moved.removed = hidden.length;
    if (Object.keys(moved).length) logger.info({ event: 'debate.swept', ...moved, request_id: requestId });
    return moved;
  };
}
