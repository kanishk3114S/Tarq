const DAY_MS = 24 * 60 * 60 * 1000;
const SHOWN = 35;

/** The last five weeks as whole columns, so a row starts on the weekday the page starts with. @param {string[]} days @param {string} today */
export function calendarOf(days, today) {
  const done = new Set(days);
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: SHOWN }, (_, index) => {
    const date = new Date(end - (SHOWN - 1 - index) * DAY_MS).toISOString().slice(0, 10);
    return { date, done: done.has(date), isToday: date === today };
  });
}
