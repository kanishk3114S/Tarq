import { Router } from 'express';
import { validateBody } from '../../middleware/validate.js';
import { sendData } from '../../platform/envelope.js';
import { visitOf } from '../auth/routes.js';

/**
 * The areas only an admin sees (PRD 26). Mounted behind the role and the code.
 * @param {{admin: any, spend: any, switches: any, evaluatorVersions: any}} services
 */
export function adminAreas({ admin, spend, switches, evaluatorVersions }) {
  const router = Router();
  const { users, reviews, jobs } = admin;
  const who = (res) => [res.locals.user, res.locals.requestId];

  // Not a GET: an email address must never be part of an address, where logs and histories keep it (SEC-07).
  router.post('/users/search', validateBody('admin-user-query'), async (req, res) => {
    sendData(res, await users.search(req.body.q));
  });
  router.post('/users/resend', validateBody('admin-resend-request'), async (req, res) => {
    sendData(res, await users.resend(res.locals.user, req.body.email, visitOf(req, res)), { status: 202 });
  });
  router.get('/users/:id', async (req, res) => sendData(res, await users.detail(req.params.id)));
  router.post('/users/:id/action', validateBody('admin-user-action-request'), async (req, res) => {
    sendData(res, await users.act(res.locals.user, req.params.id, req.body, visitOf(req, res)));
  });

  router.get('/reviews', async (_req, res) => sendData(res, await reviews.list()));
  router.get('/reviews/:id', async (req, res) => {
    const [actor, requestId] = who(res);
    sendData(res, await reviews.read(actor, req.params.id, requestId));
  });
  router.post('/reviews/:id/resolve', validateBody('admin-review-resolve-request'), async (req, res) => {
    const [actor, requestId] = who(res);
    sendData(res, await reviews.resolve(actor, req.params.id, req.body, requestId));
  });

  router.get('/jobs', async (_req, res) => sendData(res, await jobs.list()));
  router.post('/jobs/retry', validateBody('admin-job-retry-request'), async (req, res) => {
    const [actor, requestId] = who(res);
    sendData(res, await jobs.retry(actor, req.body, requestId));
  });
  router.post('/jobs/discard', validateBody('admin-job-discard-request'), async (req, res) => {
    const [actor, requestId] = who(res);
    sendData(res, await jobs.discard(actor, req.body, requestId));
  });

  router.get('/spend', async (_req, res) => sendData(res, await spend.report()));
  router.put('/spend/caps', validateBody('admin-caps-request'), async (req, res) => {
    const [actor, requestId] = who(res);
    await switches.setCaps(actor, req.body, requestId);
    sendData(res, await spend.report());
  });

  router.get('/switches', async (_req, res) => sendData(res, await switches.list()));
  router.put('/switches/:key', validateBody('admin-switch-request'), async (req, res) => {
    const [actor, requestId] = who(res);
    sendData(res, await switches.set(actor, req.params.key, req.body, requestId));
  });

  router.get('/evaluator', async (_req, res) => sendData(res, await evaluatorVersions.list()));
  router.post('/evaluator/activate', validateBody('admin-evaluator-request'), async (req, res) => {
    const [actor, requestId] = who(res);
    sendData(res, await evaluatorVersions.activate(actor, req.body, requestId));
  });
  return router;
}
