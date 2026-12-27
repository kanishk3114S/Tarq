import { randomBytes, timingSafeEqual } from 'node:crypto';
import { SignJWT, errors, jwtVerify } from 'jose';
import { hmac, sha256 } from '../../platform/crypto.js';
import { AppError } from '../../platform/errors.js';

const AUDIENCE = 'tarq-web';
const TOKEN = /^([\w-]{22})\.([\w-]{43})\.([0-9a-f]{32})$/;

/**
 * Access tokens are short JWTs. Refresh tokens are random, with a stamp that proves we made them: only then does an
 * old one count as reuse, so nobody can end another person's session with a made-up token.
 * @param {{secret: string, issuer: string, minutes: number}} options
 */
export function createTokens({ secret, issuer, minutes }) {
  const key = new TextEncoder().encode(secret);
  const stamp = (family, value) => hmac(secret, 'refresh', family, value).slice(0, 32);
  return {
    accessSeconds: minutes * 60,
    /** @param {{userId: string, sessionId: string, role: string}} claims */
    signAccess: ({ userId, sessionId, role }) =>
      new SignJWT({ sid: sessionId, role })
        .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt' })
        .setSubject(userId)
        .setIssuedAt()
        .setExpirationTime(`${minutes}m`)
        .setIssuer(issuer)
        .setAudience(AUDIENCE)
        .sign(key),
    /** @param {string} token @returns {Promise<{userId: string, sessionId: string}>} */
    async readAccess(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: ['HS256'],
          typ: 'at+jwt',
          issuer,
          audience: AUDIENCE,
          requiredClaims: ['sub', 'sid', 'role', 'iat', 'exp'],
        });
        return { userId: String(payload.sub), sessionId: String(payload.sid) };
      } catch (cause) {
        if (cause instanceof errors.JWTExpired)
          throw new AppError('SESSION_EXPIRED', 'Sign in again to go on.', { cause });
        throw new AppError('UNAUTHENTICATED', 'Sign in to see this.', { cause });
      }
    },
    /** @param {string} [family] Leave out to begin a new family. */
    newRefresh(family = randomBytes(16).toString('base64url')) {
      const value = randomBytes(32).toString('base64url');
      return { family, token: `${family}.${value}.${stamp(family, value)}` };
    },
    /** @param {unknown} token @returns {{family: string, hash: string} | null} Null when we did not make it. */
    readRefresh(token) {
      const [, family, value, given] = (typeof token === 'string' && TOKEN.exec(token)) || [];
      if (!family || !timingSafeEqual(Buffer.from(given), Buffer.from(stamp(family, value)))) return null;
      return { family, hash: sha256(token) };
    },
    hash: sha256,
  };
}
