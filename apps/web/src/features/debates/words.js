import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';

const { debates, modes, onboarding } = messages;

/** How long a debate is, in its own unit. @param {{mode: string, config: any}} debate */
export function lengthOf({ mode, config }) {
  if (mode !== 'solo') return fill(debates.rounds, { count: config.rounds });
  return config.length_minutes === 1 ? debates.minute : fill(debates.minutes, { count: config.length_minutes });
}

/** The choices of a debate in one line. @param {any} debate */
export const choicesOf = (debate) =>
  [lengthOf(debate), onboarding.difficulties[debate.difficulty], onboarding.languages[debate.language]].join(', ');

/** What stands where a score would: the score, why there is none, or the state (HIST-01). @param {any} debate */
export function resultOf({ status, score, end_reason: reason }) {
  if (score) return { score: score.total, text: score.label };
  return { score: null, text: debates.reasons[reason] ?? debates.status[status] };
}

/** @param {{limit: number, left: number}} quota @param {string} mode @param {string} resetsAt */
export function quotaText({ limit, left }, mode, resetsAt) {
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(new Date(resetsAt));
  return fill(left ? debates.quota : debates.quotaNone, { left, limit, mode: modes[mode], time });
}
