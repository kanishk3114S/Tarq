import { readFileSync } from 'node:fs';
import { CONTRACTS_DIR } from './paths.js';

/** Appendix E codes and their HTTP status, read from the shared contract. */
export const ERROR_STATUS = Object.freeze(
  JSON.parse(readFileSync(new URL('schemas/error-codes.json', CONTRACTS_DIR), 'utf8')),
);

/**
 * An expected failure that is safe to show to a client.
 * `message` is user-facing. Put anything internal in `cause`, which is logged and never sent.
 */
export class AppError extends Error {
  /**
   * @param {string} code One of the Appendix E codes.
   * @param {string} message Text that is safe to show to the user.
   * @param {{details?: {field: string, issue: string}[], retryable?: boolean, retryAfter?: number, cause?: unknown}} [options] `retryAfter` in seconds.
   */
  constructor(code, message, { details = [], retryable = false, retryAfter, cause } = {}) {
    if (!(code in ERROR_STATUS)) throw new TypeError(`Unknown error code: ${code}`);
    super(message, { cause });
    this.name = 'AppError';
    this.code = code;
    this.status = ERROR_STATUS[code];
    this.details = details;
    this.retryable = retryable;
    this.retryAfter = retryAfter;
  }
}
