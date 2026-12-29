import { Router } from 'express';
import { requireOurPage, requireUser } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendData } from '../../platform/envelope.js';

/** Over https the browser itself refuses this name from a page that is not secure. */
const nameOf = (isSecure) => `${isSecure ? '__Secure-' : ''}tarq_refresh`;
const COOKIE_PATH = '/api/v1/auth';

const readCookie = (req) => {
  const name = nameOf(req.app.get('secure cookies'));
  return (req.get('cookie') ?? '')
    .split(';')
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`))
    ?.slice(name.length + 1);
};

/** Cloudflare says XX for unknown and T1 for Tor. @param {import('express').Request} req */
const countryOf = (req) => {
  const name = req.app.get('country header');
  const code = name ? (req.get(name) ?? '').toUpperCase() : '';
  return /^[A-Z]{2}$/.test(code) && code !== 'XX' ? code : null;
};

/** @param {import('express').Request} req @param {import('express').Response} res @returns {import('./sessions.js').Visit} */
export const visitOf = (req, res) => ({
  ip: req.ip ?? '',
  country: countryOf(req),
  userAgent: req.get('user-agent'),
  requestId: res.locals.requestId,
  refreshToken: readCookie(req),
});

/**
 * @param {{auth: {sessions: any, registration: any, signIn: any}, config: any, presentUser: (user: any) => object, accessSeconds: number}} dependencies
 */
export function authRoutes({ auth, config, presentUser, accessSeconds }) {
  const { sessions, registration, signIn } = auth;
  const COOKIE = nameOf(config.secureCookies);
  const cookie = {
    httpOnly: true,
    secure: config.secureCookies,
    sameSite: /** @type {const} */ ('strict'),
    path: COOKIE_PATH,
  };
  const router = Router();
  router.use(requireOurPage(config.webOrigins));

  const sendSession = (res, { user, accessToken, refresh }) => {
    if (refresh) res.cookie(COOKIE, refresh.token, { ...cookie, maxAge: refresh.maxAge });
    sendData(res, { access_token: accessToken, expires_in_seconds: accessSeconds, user: presentUser(user) });
  };
  const sent = (res, data) => sendData(res, data, { status: 202 });

  router.post('/register', validateBody('auth-register-request'), async (req, res) => {
    sent(res, await registration.register(req.body, visitOf(req, res)));
  });
  router.post('/verify-email', validateBody('auth-verify-email-request'), async (req, res) => {
    sendSession(res, await registration.verify(req.body, visitOf(req, res)));
  });
  router.post('/login', validateBody('auth-login-request'), async (req, res) => {
    sendSession(res, await signIn.withPassword(req.body, visitOf(req, res)));
  });
  router.post('/otp/send', validateBody('auth-otp-send-request'), async (req, res) => {
    const { email, registration_id: id } = req.body;
    const visit = visitOf(req, res);
    sent(res, id ? await registration.resend(id, visit) : await signIn.sendSignInCode(email, visit));
  });
  router.post('/otp/verify', validateBody('auth-code-request'), async (req, res) => {
    sendSession(res, await signIn.withCode(req.body, visitOf(req, res)));
  });
  router.post('/password/forgot', validateBody('auth-email-request'), async (req, res) => {
    sent(res, await signIn.sendResetCode(req.body.email, visitOf(req, res)));
  });
  router.post('/password/reset', validateBody('auth-password-reset-request'), async (req, res) => {
    await signIn.reset(req.body, visitOf(req, res));
    res.clearCookie(COOKIE, cookie);
    sendData(res, {});
  });
  router.post('/refresh', async (req, res) => {
    try {
      sendSession(res, await sessions.refresh(visitOf(req, res)));
    } catch (error) {
      if (error.code === 'SESSION_EXPIRED') res.clearCookie(COOKIE, cookie);
      throw error;
    }
  });
  router.post('/logout', async (req, res) => {
    await sessions.signOut(readCookie(req));
    res.clearCookie(COOKIE, cookie);
    sendData(res, {});
  });
  router.post('/logout-all', requireUser(sessions), async (_req, res) => {
    await sessions.signOutEverywhere(res.locals.user._id);
    res.clearCookie(COOKIE, cookie);
    sendData(res, {});
  });
  return router;
}
