import { decodeCursor, toPage } from '../../platform/cursor.js';
import { AppError } from '../../platform/errors.js';

const HOUR_MS = 60 * 60 * 1000;

/** The moment a day starts where somebody lives. @param {string} day @param {string} timezone */
export function startOfDay(day, timezone) {
  const wanted = Date.parse(`${day}T00:00:00Z`);
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hourCycle: 'h23',
    dateStyle: 'short',
    timeStyle: 'medium',
  });
  const shown = (time) => {
    const part = Object.fromEntries(format.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(part.year, part.month - 1, part.day, part.hour, part.minute, part.second);
  };
  const first = wanted - (shown(wanted) - wanted);
  // The clock may change between the two moments, so look once more from the better guess.
  return new Date(first - (shown(first) - wanted));
}

/** HIST-01 to HIST-03. @param {{debates: ReturnType<typeof import('./repository.js').createDebateRepository>, limits: any}} dependencies */
export const createHistory = ({ debates, limits }) => ({
  /** @param {any} user @param {Record<string, string>} query Already checked against its contract. */
  async list(user, { from, to, cursor, limit, score_min: min, score_max: max, ...filter }) {
    if (from && to && from > to) {
      throw new AppError('VALIDATION_ERROR', 'The first day must come before the last.', {
        details: [{ field: 'to', issue: 'before_from' }],
      });
    }
    const size = Math.min(Math.max(1, Number(limit ?? limits.page_size)), limits.page_size_max);
    const position = decodeCursor(cursor, ['number', 'string']);
    const end = to && startOfDay(new Date(Date.parse(to) + 24 * HOUR_MS).toISOString().slice(0, 10), user.timezone);
    const rows = await debates.list(user._id, {
      ...filter,
      from: from && startOfDay(from, user.timezone),
      to: end,
      scoreMin: min === undefined ? undefined : Number(min),
      scoreMax: max === undefined ? undefined : Number(max),
      after: position && { at: new Date(position[0]), id: position[1] },
      limit: size + 1,
    });
    return toPage(rows, size, (debate) => [debate.created_at.getTime(), debate._id]);
  },
});
