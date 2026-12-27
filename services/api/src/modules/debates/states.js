/** PRD 8.1. The only place that says which change of state is allowed. */
export const TRANSITIONS = Object.freeze({
  draft: ['active', 'cancelled', 'expired'],
  active: ['paused', 'ending', 'cancelled', 'abandoned'],
  paused: ['active', 'ending', 'cancelled', 'abandoned'],
  ending: ['evaluating', 'completed'],
  evaluating: ['completed', 'evaluation_failed'],
  evaluation_failed: ['evaluating'],
  completed: [],
  cancelled: [],
  /** LIFE-04: "Get my report anyway", once there is an evaluator to ask (Phase 4). */
  abandoned: [],
  expired: [],
});
export const STATES = Object.freeze(Object.keys(TRANSITIONS));

/** @param {string} from @param {string} to */
export const canMove = (from, to) => Object.hasOwn(TRANSITIONS, from) && TRANSITIONS[from].includes(to);

/** Still doing something, so it cannot be deleted. */
export const RUNNING = Object.freeze(['active', 'ending', 'evaluating']);
/** Over, so it can be argued again. */
export const OVER = Object.freeze(['completed', 'cancelled', 'abandoned', 'evaluation_failed']);
