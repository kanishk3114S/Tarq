/**
 * What Node keeps about a running discussion (`debates.live_state`). `group` is the state that Python's rules work
 * on: Node hands it over, saves what comes back, and never works out by itself who is next.
 */
const EMPTY = Object.freeze({
  schema_version: 1,
  user_claims: [],
  agent_claims: [],
  open_questions: [],
  obligations: [],
  moves_used: [],
  summary: '',
});
export const AGENTS = ['agent_a', 'agent_b'];
const BUDGET_USED_UP = 0.9;

/** @param {number} rounds */
export const newDiscussion = (rounds) => ({
  schema_version: 1,
  stage: 'opening',
  round: 0,
  rounds,
  message_number: 0,
  agent_messages_this_round: 0,
  agent_messages_in_a_row: 0,
  is_user_window_open: false,
  passes: 0,
  spoken: { agent_a: 0, agent_b: 0 },
  mentioned: [],
  ledger: EMPTY,
});

/** One thing that happened and that the agents have not dealt with yet. @param {object} event @param {number} now */
export const stepFor = (event, now) => ({
  id: `stp_${crypto.randomUUID().replaceAll('-', '')}`,
  at: new Date(now).toISOString(),
  event,
});

/** Out of time, or nearly out of tokens or money: the round that runs is the last one (CTX-02, PRD 56.3). @param {any} live @param {number} budget @param {number} now @param {boolean} [isFull] */
export function stateToSend(live, budget, now, isFull = false) {
  const isShort = isFull || live.spent_tokens >= budget * BUDGET_USED_UP || now >= Date.parse(live.ends_at);
  return isShort ? { ...live.group, rounds: Math.max(1, live.group.round) } : live.group;
}

/** Rounds that are over. @param {any} state */
export const roundsDone = ({ stage, round }) => (['closing', 'over'].includes(stage) ? round : Math.max(0, round - 1));

/** For the room: who is next and until when. @param {any} live */
export const presentDiscussion = (live) => ({
  next: live.step ? (live.speaking ?? null) : live.group.is_user_window_open ? 'user' : null,
  window_ends_at: live.step ? null : live.window_ends_at,
  hand_raised: live.hand_raised,
  passes: live.group.passes,
});
