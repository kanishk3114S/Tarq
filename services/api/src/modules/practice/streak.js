import { daysBetween } from '../../platform/local-time.js';

const DAYS_PER_FREEZE = 7;
const MAX_FREEZES = 2;
const ZONE_REST_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * PRD 24.2, from nothing but the days that were earned, so it can be worked out again at any time.
 * Seven days in a row earn a freeze, two at most. A missed day uses one by itself. Without one the streak starts over.
 * @param {string[]} days Calendar days in the order they were earned. @param {string} today
 */
export function streakOf(days, today) {
  let current = 0;
  let best = 0;
  let freezes = 0;
  let last = null;
  let saved = false;
  const miss = (count) => {
    if (count <= freezes) {
      freezes -= count;
      return true;
    }
    current = 0;
    freezes = 0;
    return false;
  };
  for (const day of days) {
    // After a flight west a day can come a second time. It counts once and never fills an older gap (STREAK-03).
    if (last !== null && daysBetween(last, day) <= 0) continue;
    const missed = last === null ? 0 : daysBetween(last, day) - 1;
    saved = missed > 0 && miss(missed);
    current += 1;
    best = Math.max(best, current);
    if (current % DAYS_PER_FREEZE === 0) freezes = Math.min(MAX_FREEZES, freezes + 1);
    last = day;
  }
  // Days missed since then, today not among them: it is not over yet.
  const behind = last === null ? 0 : Math.max(0, daysBetween(last, today) - 1);
  const before = current;
  if (behind) miss(behind);
  return {
    current,
    best,
    freezes,
    last_day: last,
    done_today: last !== null && daysBetween(last, today) <= 0,
    /** The streak that ended, for one neutral sentence (STREAK-04). */
    lost: current === 0 && before > 0 ? before : null,
    /** The last gap was covered, so the page can say why the streak is still there. */
    freeze_used: behind > 0 ? current > 0 : saved,
  };
}

/**
 * STREAK-03. The zone that decides which day it is. It follows the profile, but only once every seven days.
 * @param {{timezone: string, practice_zone?: {name: string, since: Date} | null}} user @param {Date} now
 * @returns {{name: string, since: Date, changed: boolean}}
 */
export function practiceZone({ timezone, practice_zone: zone }, now) {
  if (!zone) return { name: timezone, since: new Date(0), changed: true };
  const rested = now.getTime() - zone.since.getTime() >= ZONE_REST_DAYS * DAY_MS;
  if (zone.name === timezone || !rested) return { ...zone, changed: false };
  return { name: timezone, since: now, changed: true };
}
