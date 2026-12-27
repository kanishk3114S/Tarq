import { createHash, createHmac } from 'node:crypto';

/**
 * Sign an internal request (ARCH-02).
 * The signed text is METHOD, PATH, TIMESTAMP and SHA-256 of the body, joined by newlines.
 * @param {{key: string, method: string, path: string, timestamp: string, body: string | Buffer}} request
 */
export function signRequest({ key, method, path, timestamp, body }) {
  const bodyHash = createHash('sha256').update(body).digest('hex');
  const text = [method.toUpperCase(), path, timestamp, bodyHash].join('\n');
  return `v1=${createHmac('sha256', key).update(text).digest('hex')}`;
}
