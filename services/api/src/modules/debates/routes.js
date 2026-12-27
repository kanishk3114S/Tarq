import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { decodeCursor, toPage } from '../../platform/cursor.js';
import { sendData } from '../../platform/envelope.js';
import { presentDebate, presentTurn } from './present.js';

const ACTIONS = ['pause', 'resume', 'end', 'cancel'];
const TURNS_PER_PAGE = 50;

/**
 * Somebody else's debate answers 404 everywhere, exactly like one that does not exist (PRD 27).
 * @param {{sessions: any, debates: ReturnType<typeof import('./service.js').createDebateService>, history: any, modes: string[]}} dependencies
 */
export function debateRoutes({ sessions, debates, history, modes }) {
  const router = Router();
  const send = (res, debate, status) => sendData(res, presentDebate(debate, modes), { status });
  router.use(requireUser(sessions));

  router.get('/', validateQuery('debate-list-query'), async (req, res) => {
    const { items, nextCursor } = await history.list(res.locals.user, req.query);
    sendData(res, { debates: items.map((debate) => presentDebate(debate, modes)) }, { nextCursor });
  });
  router.post('/', validateBody('debate-create-request'), async (req, res) => {
    const { user, requestId } = res.locals;
    send(res, await debates.create(user, req.body, req.get('idempotency-key'), requestId), 201);
  });
  router.get('/setup', async (_req, res) => sendData(res, await debates.setup(res.locals.user)));

  router.get('/:id', async (req, res) => send(res, await debates.get(res.locals.user._id, req.params.id)));
  router.patch('/:id', validateBody('debate-update-request'), async (req, res) => {
    send(res, await debates.update(res.locals.user, req.params.id, req.body));
  });
  router.delete('/:id', async (req, res) => {
    sendData(res, await debates.remove(res.locals.user._id, req.params.id));
  });
  router.post('/:id/restore', async (req, res) => {
    send(res, await debates.restore(res.locals.user._id, req.params.id));
  });
  router.post('/:id/start', validateBody('debate-action-request'), async (req, res) => {
    const { user, requestId } = res.locals;
    send(res, await debates.start(user, req.params.id, req.body, req.get('idempotency-key'), requestId));
  });
  router.post('/:id/repeat', validateBody('debate-repeat-request'), async (req, res) => {
    const { user, requestId } = res.locals;
    send(res, await debates.repeat(user, req.params.id, req.body, req.get('idempotency-key'), requestId), 201);
  });
  for (const action of ACTIONS) {
    router.post(`/:id/${action}`, validateBody('debate-action-request'), async (req, res) => {
      send(res, await debates[action](res.locals.user._id, req.params.id, req.body, res.locals.requestId));
    });
  }
  router.get('/:id/turns', async (req, res) => {
    const [after] = decodeCursor(req.query.cursor, ['number']) ?? [0];
    const rows = await debates.turns(res.locals.user._id, req.params.id, after, TURNS_PER_PAGE + 1);
    const { items, nextCursor } = toPage(rows, TURNS_PER_PAGE, (turn) => [turn.sequence_number]);
    sendData(res, { turns: items.map(presentTurn) }, { nextCursor });
  });
  return router;
}
