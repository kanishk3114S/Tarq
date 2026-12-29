import messages from '../messages/app.en.json';
import { fill } from './format.js';

const { errors } = messages;

/** A waiting time in words. @param {number} seconds */
export const waitText = (seconds) =>
  seconds < 120
    ? fill(errors.seconds, { count: Math.max(1, seconds) })
    : fill(errors.minutes, { count: Math.ceil(seconds / 60) });

/** What to tell somebody, by the exact reason or by error code, so our words never depend on the server's. @param {any} error */
export const errorText = (error) =>
  fill(errors.because[error?.details?.[0]?.issue] ?? errors[error?.code] ?? errors.fallback, {
    seconds: error?.retryAfter ?? 0,
    wait: waitText(error?.retryAfter || 60),
  });

/** Problems the server found, by field. @param {any} error @returns {Record<string, string>} */
export const fieldErrors = (error) =>
  Object.fromEntries(
    (error?.details ?? [])
      .filter(({ issue }) => errors.fields[issue])
      .map(({ field, issue }) => [field, errors.fields[issue]]),
  );
