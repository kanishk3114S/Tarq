import express, { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendData } from '../../platform/envelope.js';

/** @param {any} services */
export function analyticsRoutes({ auth, progress, speech }) {
  const router = Router();
  router.use(requireUser(auth.sessions));
  router.get('/skills', async (_req, res) => sendData(res, await progress.skills(res.locals.user._id)));
  router.get('/progress', async (_req, res) => sendData(res, await progress.progress(res.locals.user._id)));
  router.get('/practice', async (_req, res) => sendData(res, await progress.practice(res.locals.user._id)));
  router.get('/speech', async (_req, res) => sendData(res, await speech.of(res.locals.user._id)));
  return router;
}

/** @param {any} services */
export function notificationRoutes({ auth, notifications }) {
  const router = Router();
  /**
   * NOTIF-01, RFC 8058. Before the session check: a mail program sends this, and the sealed token says who it is for.
   * The page sends it in the body, a mail program in the address. The log holds the route and never the address.
   */
  const form = express.urlencoded({ extended: false, limit: '1kb' });
  router.post('/unsubscribe', form, validateBody('unsubscribe-request'), async (req, res) => {
    sendData(res, await notifications.unsubscribe(req.body.token ?? req.query.token));
  });
  router.use(requireUser(auth.sessions));
  router.get('/', async (_req, res) => sendData(res, await notifications.list(res.locals.user._id)));
  router.post('/read', validateBody('notifications-read-request'), async (req, res) => {
    sendData(res, await notifications.read(res.locals.user._id, req.body));
  });
  return router;
}
