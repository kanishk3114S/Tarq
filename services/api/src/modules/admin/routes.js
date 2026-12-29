import { Router } from 'express';
import { requireRole, requireUser } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendData } from '../../platform/envelope.js';
import { visitOf } from '../auth/routes.js';
import { adminAreas } from './areas.js';

const HOUR_MS = 60 * 60 * 1000;
const EDITORS = ['content_editor', 'admin'];

/**
 * PRD 26. For people without the role none of this exists. With it, a code opens it for some hours.
 * @param {{sessions: any, account: any, editor: ReturnType<typeof import('../topics/editor.js').createTopicEditor>, practice: any, stepUpHours: number, services: any}} dependencies
 */
export function adminRoutes({ sessions, account, editor, practice, stepUpHours, services }) {
  const router = Router();
  const access = (res, session) =>
    sendData(res, {
      role: res.locals.user.role,
      open_until: new Date(session.stepped_up_at.getTime() + stepUpHours * HOUR_MS).toISOString(),
    });
  router.use(requireUser(sessions), requireRole({ roles: EDITORS }));
  router.post('/step-up', validateBody('admin-step-up-request'), async (req, res) => {
    if (!req.body.code) {
      return sendData(res, await account.sendStepUpCode(res.locals.user, visitOf(req, res)), { status: 202 });
    }
    return access(res, await account.stepUp(res.locals, req.body.code));
  });

  router.use(requireRole({ roles: EDITORS, hours: stepUpHours }));
  router.get('/access', (_req, res) => access(res, res.locals.session));
  router.get('/topics', validateQuery('admin-topic-query'), async (req, res) => {
    const { topics, nextCursor } = await editor.list(req.query);
    sendData(res, { topics }, { nextCursor });
  });
  router.post('/topics', validateBody('topic-save-request'), async (req, res) => {
    sendData(res, await editor.create(res.locals.user, req.body, res.locals.requestId), { status: 201 });
  });
  router.get('/topics/:id', async (req, res) => sendData(res, await editor.get(req.params.id)));
  router.put('/topics/:id', validateBody('topic-save-request'), async (req, res) => {
    sendData(res, await editor.save(res.locals.user, req.params.id, req.body, res.locals.requestId));
  });
  router.post('/topics/:id/status', validateBody('topic-status-request'), async (req, res) => {
    sendData(res, await editor.move(res.locals.user, req.params.id, req.body, res.locals.requestId));
  });
  router.get('/daily', async (_req, res) => sendData(res, await practice.plan()));
  router.put('/daily/:date', validateBody('admin-daily-request'), async (req, res) => {
    const { user, requestId } = res.locals;
    sendData(res, await practice.schedule(user, req.params.date, req.body.topic_id, requestId));
  });
  router.use(requireRole({ roles: ['admin'], hours: stepUpHours }), adminAreas(services));
  return router;
}
