import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes } from 'node:crypto';

const IV_BYTES = 12;
const TAG_BYTES = 16;
const keys = new Map();

/** A separate encryption key from a configured secret. @param {string} secret */
const keyFrom = (secret) => {
  if (!keys.has(secret)) keys.set(secret, Buffer.from(hkdfSync('sha256', secret, '', 'tarq-sealed-v1', 32)));
  return keys.get(secret);
};

/**
 * Encrypt a small value, so Redis and MongoDB never hold it readable (JOB-02).
 * @param {object} value
 * @param {string} secret
 * @returns {string} base64url
 */
export function seal(value, secret) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

/** Throws when the value was changed or sealed with another key. @param {string} sealed @param {string} secret */
export function open(sealed, secret) {
  const bytes = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret), bytes.subarray(0, IV_BYTES), {
    authTagLength: TAG_BYTES,
  });
  decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
  const body = Buffer.concat([decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
  return JSON.parse(body.toString('utf8'));
}

/** HMAC over parts that cannot run into each other. @param {string} secret @param {...string} parts */
export const hmac = (secret, ...parts) => createHmac('sha256', secret).update(JSON.stringify(parts)).digest('hex');

/** For random values only. Short or guessable ones need {@link hmac}. @param {string} value */
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
