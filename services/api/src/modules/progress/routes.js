import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { sendData } from '../../platform/envelope.js';

/** @param {any} services */
export function analyticsRoutes({ auth, progress }) {
  const router = Router();
  router.use(requireUser(auth.sessions));
  router.get('/skills', async (_req, res) => sendData(res, await progress.skills(res.locals.user._id)));
  router.get('/progress', async (_req, res) => sendData(res, await progress.progress(res.locals.user._id)));
  return router;
}

/** @param {any} services */
export function notificationRoutes({ auth, notifications }) {
  const router = Router();
  router.use(requireUser(auth.sessions));
  router.get('/', async (_req, res) => sendData(res, await notifications.list(res.locals.user._id)));
  router.post('/read', validateBody('notifications-read-request'), async (req, res) => {
    sendData(res, await notifications.read(res.locals.user._id, req.body.ids));
  });
  return router;
}
