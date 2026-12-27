import helmet from 'helmet';
import { AppError } from '../platform/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const YEAR_SECONDS = 31_536_000;

/** SEC-01. The API only returns data, so its own responses may load nothing at all. */
export const securityHeaders = () => [
  helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
    },
    strictTransportSecurity: { maxAge: YEAR_SECONDS, includeSubDomains: true },
    referrerPolicy: { policy: 'no-referrer' },
    xFrameOptions: { action: 'deny' },
    crossOriginResourcePolicy: { policy: 'same-site' },
  }),
  (_req, res, next) => {
    res.set({ 'Permissions-Policy': 'camera=(), geolocation=(), microphone=()', 'Cache-Control': 'no-store' });
    next();
  },
];

/**
 * SEC-02. Only exact origins from configuration get CORS headers. A write from any other origin is refused.
 * @param {readonly string[]} allowed
 * @returns {import('express').RequestHandler}
 */
export const cors = (allowed) => (req, res, next) => {
  res.vary('Origin');
  const origin = req.get('origin');
  if (!origin) return next();
  if (!allowed.includes(origin)) {
    if (SAFE_METHODS.has(req.method)) return next();
    return next(new AppError('ORIGIN_NOT_ALLOWED', 'This request came from a site TARQ does not know.'));
  }
  res.set({
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Expose-Headers': 'X-Request-Id, RateLimit, RateLimit-Policy, Retry-After',
  });
  if (req.method !== 'OPTIONS') return next();
  res.set({
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Idempotency-Key, Last-Event-ID, X-Request-Id, X-Tarq-Client',
    'Access-Control-Max-Age': '600',
  });
  return res.status(204).end();
};
