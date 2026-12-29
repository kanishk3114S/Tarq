import { addDays, localTime, weekday } from '../../platform/local-time.js';

const MONDAY = 1;
/** A worker that was away for some hours still tells people on the same day, but nobody at night. */
const LAST_HOUR = 21;
const RECENT_DAYS = 9;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * PRD 25: the two messages nobody caused by a click. Runs often and says everything once (NOTIF-03).
 * @param {{users: any, debates: any, notifications: any, practice: any, rules: any, now?: () => number}} dependencies
 */
export function createReminders({ users, debates, notifications, practice, rules, now = Date.now }) {
  const isTime = (hour, from) => hour >= from && hour < LAST_HOUR;

  /** Only to people who asked for it, only while there is a streak, and never twice on one day. */
  async function streaks() {
    for await (const user of users.withSwitch(['streak_reminder', 'streak_reminder_app'])) {
      if (!isTime(localTime(new Date(now()), user.timezone).hour, rules.streak_hour)) continue;
      const today = practice.todayOf(user);
      const streak = await practice.streakFor(user, today);
      if (!streak.current || streak.done_today) continue;
      await notifications.add(user, { type: 'streak_reminder', entity_id: today, count: streak.current });
    }
  }

  /** On Monday morning, about the week before, to people who debated in it. */
  async function weeks() {
    const at = new Date(now());
    for (const userId of await debates.activeSince(new Date(now() - RECENT_DAYS * DAY_MS))) {
      const user = await users.find(userId);
      if (user?.status !== 'active') continue;
      const { day, hour } = localTime(at, user.timezone);
      if (weekday(day) !== MONDAY || !isTime(hour, rules.weekly_hour)) continue;
      const from = addDays(day, -7);
      const days = (await debates.history(userId)).map((row) => localTime(row.completed_at, user.timezone).day);
      const count = days.filter((item) => item >= from && item < day).length;
      if (count) await notifications.add(user, { type: 'weekly_progress', entity_id: from, count });
    }
  }
  return async () => {
    await streaks();
    await weeks();
  };
}
