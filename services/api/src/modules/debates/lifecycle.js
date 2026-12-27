import { inTransaction, isDuplicate } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { canMove } from './states.js';

const conflict = () => new AppError('DEBATE_STATE_CONFLICT', 'This debate has moved on. Reload to see where it is.');
/** What each arrival writes besides the state itself. */
const STAMPS = {
  active: (debate, now) => ({ started_at: debate.started_at ?? now }),
  ending: (_debate, now) => ({ ended_at: now }),
  completed: (_debate, now) => ({ completed_at: now }),
  cancelled: (_debate, now) => ({ ended_at: now }),
  abandoned: (_debate, now) => ({ ended_at: now }),
};

/**
 * LIFE-01: the one function that changes a debate's state, and LIFE-06: the line it leaves behind.
 * @param {{db: import('mongoose').Connection, debates: ReturnType<typeof import('./repository.js').createDebateRepository>, logger: import('pino').Logger}} dependencies
 */
export function createLifecycle({ db, debates, logger }) {
  /**
   * @param {any} debate As it was read. Its state and version must still be true in the database.
   * @param {{to: string, actor: 'user' | 'system', reason: string, requestId: string, changes?: object}} move
   * @param {import('mongoose').ClientSession} [session] To make it part of a larger change.
   */
  async function transition(debate, { to, actor, reason, requestId, changes = {} }, session) {
    if (!session) {
      return inTransaction(db, (own) => transition(debate, { to, actor, reason, requestId, changes }, own));
    }
    if (!canMove(debate.status, to)) throw conflict();
    const now = new Date();
    const moved = await debates.move(
      {
        id: debate._id,
        userId: debate.user_id,
        from: debate.status,
        version: debate.version,
        to,
        changes: { ...STAMPS[to]?.(debate, now), last_activity_at: now, ...changes },
      },
      session,
    );
    if (!moved) throw conflict();
    await debates.addEvent(
      { debate_id: debate._id, type: 'transition', from: debate.status, to, actor, reason, request_id: requestId },
      session,
    );
    logger.info({
      event: 'debate.transition',
      debate_id: debate._id,
      from: debate.status,
      to,
      actor,
      reason,
      request_id: requestId,
    });
    return moved;
  }

  /** Two at once are stopped by a unique index. Say which debate is in the way (LIFE-03). @template T @param {any} userId @param {() => Promise<T>} work @returns {Promise<T>} */
  async function onlyOneActive(userId, work) {
    try {
      return await work();
    } catch (error) {
      if (!isDuplicate(error, 'one_active')) throw error;
      const active = await debates.findActive(userId);
      throw new AppError('ACTIVE_DEBATE_EXISTS', 'You already have a debate running. Go back to it or discard it.', {
        details: active ? [{ field: 'debate_id', issue: active._id }] : [],
      });
    }
  }
  return { transition, onlyOneActive, conflict };
}
