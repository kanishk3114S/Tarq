import pino from 'pino';

const HIDDEN = '[redacted]';
const MAX_DEPTH = 6;

// SEC-07. Keys are compared without case or separators, so accessToken, access_token and Access-Token all match.
const HIDDEN_KEY =
  /password|passphrase|secret|otp|token$|authorization|cookie|transcript|signedurl|signature|apikey|hmac|email|^(ip|ipaddress|remoteaddress|xforwardedfor)$|^(text|sentences|body|quote|content|attempt)$/;
const EMAIL = /[\w.+%-]+@[\w-]+(\.[\w-]+)+/g;
const CREDENTIAL = /\b(bearer|basic)\s+[\w.~+/=-]+/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]+/g;
const URL_USERINFO = /:\/\/[^\s/@]+@/g;
const QUERY = /(https?:\/\/[^\s?]+)\?\S+/g;
const IPV4 = /\b(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}\b/g;

/** @param {string} text */
const cleanText = (text) =>
  text
    .replace(CREDENTIAL, HIDDEN)
    .replace(JWT, HIDDEN)
    .replace(URL_USERINFO, `://${HIDDEN}@`)
    .replace(QUERY, `$1?${HIDDEN}`)
    .replace(EMAIL, HIDDEN)
    .replace(IPV4, '$1.$2.x.x');

/**
 * Remove private values from anything about to be logged.
 * @param {unknown} value
 * @param {number} [depth]
 * @returns {unknown}
 */
export function redact(value, depth = 0) {
  if (typeof value === 'string') return cleanText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[truncated]';
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      type: value.name,
      code: value.code,
      message: cleanText(value.message),
      stack: cleanText(value.stack ?? ''),
      ...(value.cause === undefined ? {} : { cause: redact(value.cause, depth + 1) }),
    };
  }
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => redact(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      HIDDEN_KEY.test(key.toLowerCase().replace(/[-_]/g, '')) ? HIDDEN : redact(item, depth + 1),
    ]),
  );
}

/**
 * Structured JSON logs (OBS-02). Call as `logger.info({ event: 'job.completed', ...ids })`.
 * @param {{service: string, level: string, release?: string}} options
 * @param {import('pino').DestinationStream} [destination]
 */
export function createLogger({ service, level, release }, destination) {
  return pino(
    {
      level,
      base: { service, release },
      messageKey: 'message',
      timestamp: () => `,"time":"${new Date().toISOString()}"`,
      formatters: { level: (label) => ({ level: label }), log: (record) => /** @type {object} */ (redact(record)) },
      serializers: { err: (error) => error },
      hooks: {
        logMethod(args, method) {
          method.apply(
            this,
            args.map((arg) => (typeof arg === 'string' ? cleanText(arg) : arg)),
          );
        },
      },
    },
    destination,
  );
}
