import { AppError } from './errors.js';

/** Where the next page starts, as text a client hands back untouched. @param {(string | number)[]} parts */
export const encodeCursor = (parts) => Buffer.from(JSON.stringify(parts)).toString('base64url');

/**
 * @param {string | undefined} cursor
 * @param {('string' | 'number')[]} types What each part must be. A cursor is client input like any other.
 * @returns {any[] | null}
 */
export function decodeCursor(cursor, types) {
  if (cursor === undefined) return null;
  try {
    const parts = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(parts) && parts.length === types.length && parts.every((part, i) => typeof part === types[i]))
      return parts;
  } catch {
    // Falls through to the same answer as a cursor of the wrong shape.
  }
  throw new AppError('VALIDATION_ERROR', 'That page does not exist.', {
    details: [{ field: 'cursor', issue: 'invalid' }],
  });
}

/** Split one row more than asked for into a page and its cursor. @template T @param {T[]} rows @param {number} limit @param {(row: T) => (string | number)[]} partsOf */
export function toPage(rows, limit, partsOf) {
  const items = rows.slice(0, limit);
  return { items, nextCursor: rows.length > limit ? encodeCursor(partsOf(items.at(-1))) : null };
}
