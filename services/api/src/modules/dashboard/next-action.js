import { MODES } from '../debates/model.js';

const byActivity = (left, right) => right.last_activity_at.getTime() - left.last_activity_at.getTime();
const action = (kind, extra = {}) => ({ kind, mode: null, debate_id: null, skill: null, ...extra });

/**
 * PRD 20: the one thing to do now. First match wins.
 * @param {{running: any, draft: any, unopened: any, unrepaired: any, tried: string[], weakest: string | null, daily: {topic: any, debate_id: string | null} | null, recent: any[]}} facts
 */
export function nextAction({ running, draft, unopened, unrepaired, tried, weakest, daily, recent }) {
  if (running) return action('continue_debate', { mode: running.mode, debate_id: running._id });
  if (draft) return action('finish_setup', { mode: draft.mode, debate_id: draft._id });
  if (unopened) return action('read_report', { mode: unopened.mode, debate_id: unopened.debate_id });
  if (unrepaired) return action('repair', { mode: unrepaired.mode, debate_id: unrepaired.debate_id });
  if (!tried.length) return action('first_debate');
  const untried = MODES.find((mode) => !tried.includes(mode));
  if (untried) return action('try_mode', { mode: untried });
  if (weakest) return action('practise_skill', { mode: 'solo', skill: weakest });
  if (daily?.topic && !daily.debate_id) return action('daily_challenge');
  return action('debate_again', { mode: recent.toSorted(byActivity)[0]?.mode ?? null });
}
