const DAY_MS = 24 * 60 * 60 * 1000;
const STEP_MS = 15 * 60 * 1000;
const formats = new Map();

/** Making a formatter is slow, and a sweep asks for thousands of times in a few zones. @param {string} zone */
function formatOf(zone) {
  if (!formats.has(zone)) {
    const parts = { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' };
    formats.set(zone, new Intl.DateTimeFormat('en-CA', { timeZone: zone, ...parts }));
  }
  return formats.get(zone);
}

/** What the clock on the wall says there. @param {Date} at @param {string} zone An IANA name. */
export function localTime(at, zone) {
  const parts = Object.fromEntries(
    formatOf(zone)
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}
/** @param {Date} at @param {string} zone @returns {string} `2026-12-29` */
export const localDay = (at, zone) => localTime(at, zone).day;

/** Calendar days have no hours, so no clock change can make one longer. @param {string} from @param {string} to */
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
/** @param {string} day @param {number} count */
export const addDays = (day, count) => new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);
/** Monday is 1. @param {string} day */
export const weekday = (day) => new Date(Date.parse(day)).getUTCDay() || 7;

/** NOTIF-01: no email between 21:00 and 09:00. @param {Date} at @param {string} zone @param {{from: number, until: number}} quiet @returns {Date} */
export function afterQuietHours(at, zone, { from, until }) {
  const isQuiet = (time) => {
    const { hour } = localTime(time, zone);
    return hour >= from || hour < until;
  };
  if (!isQuiet(at)) return at;
  // Every zone is a whole number of quarters away from UTC, and asking the zone itself survives a clock change.
  let next = new Date(Math.ceil(at.getTime() / STEP_MS) * STEP_MS);
  while (isQuiet(next)) next = new Date(next.getTime() + STEP_MS);
  return next;
}
