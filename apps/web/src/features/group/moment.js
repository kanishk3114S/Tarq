import { AGENTS } from '../room/speakers.js';

const QUOTE_MAX = 300;
const RECENT_MAX = 5;
const plain = (text) => text.replace(/\s+/g, ' ').trim();

/**
 * What is going on in a discussion right now, in one word. The server decides who is next; this only reads it.
 * @param {{turns: any[], live: any}} data
 * @returns {'over' | 'sending' | 'hearing' | 'confirm' | 'not_heard' | 'lost' | 'mine' | 'agents'}
 */
export function momentOf({ turns, live }) {
  if (!live?.group || live.phase === 'over') return 'over';
  const mine = live.group.next === 'user';
  const last = turns.findLast(({ state }) => state !== 'cancelled');
  if (last?.participant === 'user') {
    if (last.state === 'uploading' && mine) return 'sending';
    if (last.state === 'transcribing') return 'hearing';
    if (last.state === 'waiting_for_user') return 'confirm';
    if (last.state === 'failed' && mine) return 'not_heard';
    if (last.state === 'analyzing') return 'agents';
  } else if (last?.state === 'failed' && !mine) return 'lost';
  return mine ? 'mine' : 'agents';
}

/** Words that nobody else has heard, or never will. */
export const NOT_SAID = ['cancelled', 'transcribing', 'waiting_for_user'];

/** What was said since the person last spoke, their own words first, so an answer stands below what it answers. @param {any[]} turns */
export function recentOf(turns) {
  const said = turns.filter(({ content, state }) => content && !NOT_SAID.includes(state));
  const from = said.findLastIndex(({ participant }) => participant === 'user');
  return said.slice(Math.max(from, 0)).slice(-RECENT_MAX);
}

/**
 * Words to quote from a message: what is marked in it, or its first sentence. Always an exact part of the message,
 * because the server checks that (GROUP-05).
 * @param {string} content @param {string} [marked]
 */
export function quoteFrom(content, marked = '') {
  const text = plain(content);
  const chosen = plain(marked);
  if (chosen && chosen.length <= QUOTE_MAX && text.includes(chosen)) return chosen;
  const first = /^.+?[.!?।](?=\s|$)/.exec(text)?.[0] ?? text;
  if (first.length <= QUOTE_MAX) return first;
  const cut = first.slice(0, QUOTE_MAX);
  return cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : QUOTE_MAX);
}

/** What goes along with a contribution. @param {{turn: any, quote: string | null} | null} target @param {string[]} mentions */
export const aboutOf = (target, mentions) => ({
  ...(target && { reply_to_turn_id: target.turn.id }),
  ...(target?.quote && { quote: target.quote }),
  ...(mentions.length && { mentions }),
});

/** Can somebody answer this message? @param {any} turn */
export const isAnswerable = ({ participant, state }) =>
  AGENTS.includes(participant) && !['failed', 'cancelled'].includes(state);
