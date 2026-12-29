import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import { sendData } from '../../platform/envelope.js';

/** Today's topic with the streak, and the achievements (PRD 24). @param {any} services */
export function practiceRoutes({ auth, practice }) {
  const router = Router();
  router.get('/daily', requireUser(auth.sessions), async (_req, res) => {
    sendData(res, await practice.today(res.locals.user));
  });
  router.get('/achievements', requireUser(auth.sessions), async (_req, res) => {
    sendData(res, await practice.achievements(res.locals.user._id));
  });
  return router;
}
