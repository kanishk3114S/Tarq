import { AppError } from '../platform/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** @param {import('express').Request} req */
export const bearer = (req) => /^Bearer ([\w.-]+)$/.exec(req.get('authorization') ?? '')?.[1];

/**
 * Only for signed-in people. Puts `user` and `session` on `res.locals`.
 * @param {ReturnType<typeof import('../modules/auth/sessions.js').createSessions>} sessions
 * @returns {import('express').RequestHandler}
 */
export const requireUser = (sessions) => async (req, res, next) => {
  // Two routers may share a path. Who asks is looked up once per request.
  if (res.locals.user) return next();
  const token = bearer(req);
  if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in to see this.');
  Object.assign(res.locals, await sessions.authenticate(token));
  return next();
};

/** AUTH-15. After {@link requireUser}. @param {ReturnType<typeof import('../modules/auth/sessions.js').createSessions>} sessions @returns {import('express').RequestHandler} */
export const requireRecent = (sessions) => (_req, res, next) => {
  sessions.assertRecent(res.locals.session);
  next();
};

/**
 * PRD 26. After {@link requireUser}. The admin area does not exist for anybody without the role, so the answer is 404.
 * @param {{roles: string[], hours?: number}} options `hours` is how long a code keeps it open. Without it, no code is asked for.
 * @returns {import('express').RequestHandler}
 */
export const requireRole =
  ({ roles, hours }) =>
  (_req, res, next) => {
    const { user, session } = res.locals;
    if (!roles.includes(user.role)) throw new AppError('NOT_FOUND', "We couldn't find that.");
    const openUntil = (session.stepped_up_at?.getTime() ?? 0) + (hours ?? Infinity) * 60 * 60 * 1000;
    if (hours && openUntil <= Date.now()) throw new AppError('STEP_UP_REQUIRED', 'Enter the code we email you.');
    next();
  };

/**
 * PRD 18.4. For routes that act on the cookie: a browser must say where it is, and only our own pages can add the
 * header, because another site would need our permission first.
 * @param {readonly string[]} origins
 * @returns {import('express').RequestHandler}
 */
export const requireOurPage = (origins) => (req, _res, next) => {
  const ours = SAFE_METHODS.has(req.method)
    ? true
    : origins.includes(req.get('origin') ?? '') && req.get('x-tarq-client') === 'web';
  next(ours ? undefined : new AppError('ORIGIN_NOT_ALLOWED', 'This request came from a site TARQ does not know.'));
};
