import express, { Router } from 'express';
import { requireRecent, requireUser } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendData } from '../../platform/envelope.js';
import { visitOf } from '../auth/routes.js';
import { withNotificationDefaults } from '../notifications/rules.js';

const DEFAULT_AVATAR_SIZE = 256;

/**
 * Everything under `/users/me`. There is no route that takes another person's id.
 * @param {{sessions: any, users: any, avatars: any, account: any, exports: any, quotas: any, recordings: any, presentUser: (user: any) => object, avatarMb: number}} dependencies
 */
export function userRoutes({ sessions, users, avatars, account, exports, quotas, recordings, presentUser, avatarMb }) {
  const router = Router();
  const recent = requireRecent(sessions);
  const picture = express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: avatarMb * 1024 * 1024 });
  const sendUser = (res, user) => sendData(res, presentUser(user));
  router.use(requireUser(sessions));

  router.get('/', (_req, res) => sendUser(res, res.locals.user));
  router.patch('/', validateBody('user-update-request'), async (req, res) => {
    sendUser(res, await users.update(res.locals.user, req.body));
  });
  router.patch('/onboarding', validateBody('user-onboarding-request'), async (req, res) => {
    sendUser(res, await users.onboard(res.locals.user, req.body));
  });
  router.get('/settings', (_req, res) => sendData(res, withNotificationDefaults(res.locals.user.settings)));
  router.patch('/settings', validateBody('user-settings-update-request'), async (req, res) => {
    sendData(res, withNotificationDefaults((await users.changeSettings(res.locals.user, req.body)).settings));
  });

  router.get('/quota', async (_req, res) => sendData(res, await quotas.today(res.locals.user._id)));

  router.get('/avatar', async (req, res) => {
    const bytes = await avatars.read(res.locals.user, Number(req.query.size ?? DEFAULT_AVATAR_SIZE));
    res.type('image/webp').send(bytes);
  });
  router.put('/avatar', picture, async (req, res) => sendUser(res, await avatars.save(res.locals.user, req.body)));
  router.delete('/avatar', async (_req, res) => sendUser(res, await avatars.clear(res.locals.user)));

  router.post('/password', recent, validateBody('user-password-request'), async (req, res) => {
    await account.changePassword(res.locals, req.body.password, visitOf(req, res));
    sendData(res, {});
  });
  router.post('/email', recent, validateBody('auth-email-request'), async (req, res) => {
    sendData(res, await account.sendEmailCode(req.body.email, visitOf(req, res)), { status: 202 });
  });
  router.post('/email/verify', recent, validateBody('auth-code-request'), async (req, res) => {
    sendUser(res, await account.changeEmail(res.locals, req.body, visitOf(req, res)));
  });

  /** Every recording, at once. What was said stays as text (PRD 53.3). */
  router.delete('/recordings', async (_req, res) => {
    sendData(res, { deleted: await recordings.removeAll(res.locals.user._id) });
  });
  router.get('/sessions', async (_req, res) => {
    sendData(res, await sessions.list(res.locals.user._id, res.locals.session._id));
  });
  router.delete('/sessions/:id', async (req, res) => {
    await sessions.endOne(res.locals.user._id, req.params.id);
    sendData(res, {});
  });

  /** PRD 53.4. Asking for the copy, and opening it, both need a recent sign-in. */
  router.get('/export', async (_req, res) => sendData(res, await exports.latest(res.locals.user._id)));
  router.post('/export', recent, async (req, res) => {
    const made = await exports.create(res.locals.user, req.get('idempotency-key'), res.locals.requestId);
    sendData(res, made, { status: 202 });
  });
  router.get('/export/:id', async (req, res) => {
    sendData(res, await exports.get(res.locals.user._id, req.params.id));
  });
  router.get('/export/:id/download', recent, async (req, res) => {
    sendData(res, await exports.download(res.locals.user._id, req.params.id));
  });

  router.post('/deletion', recent, validateBody('user-deletion-request'), async (req, res) => {
    const { user } = res.locals;
    const visit = visitOf(req, res);
    if (!req.body.code) return sendData(res, await account.sendDeletionCode(user, visit), { status: 202 });
    return sendData(res, await account.scheduleDeletion(user, req.body.code, visit));
  });
  // Signing in already cancelled it: nobody with a session has a deletion waiting. Kept so a client can be sure.
  router.delete('/deletion', (_req, res) => sendData(res, { status: 'none', scheduled_for: null }));
  return router;
}
