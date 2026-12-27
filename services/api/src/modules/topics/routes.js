import { Router } from 'express';
import { requireUser } from '../../middleware/auth.js';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { sendData } from '../../platform/envelope.js';

/** Topics are the same for everybody and change rarely. */
const PUBLIC_CACHE = 'public, max-age=300, stale-while-revalidate=3600';

/** @param {{sessions: any, topics: ReturnType<typeof import('./service.js').createTopicService>}} dependencies */
export function topicRoutes({ sessions, topics }) {
  const router = Router();
  const signedIn = requireUser(sessions);
  const cached = (_req, res, next) => {
    res.set('Cache-Control', PUBLIC_CACHE);
    next();
  };

  router.get('/', validateQuery('topic-list-query'), cached, async (req, res) => {
    const { topics: items, nextCursor } = await topics.list(req.query);
    sendData(res, { topics: items }, { nextCursor });
  });
  router.get('/categories', cached, async (_req, res) => sendData(res, await topics.categories()));
  // Before `/:id`, which would otherwise take "random" for an id.
  router.get('/random', signedIn, validateQuery('topic-random-query'), async (req, res) => {
    sendData(res, await topics.random(res.locals.user._id, req.query));
  });
  router.post('/custom/check', signedIn, validateBody('topic-check-request'), async (req, res) => {
    sendData(res, await topics.check(res.locals.user, req.body, res.locals.requestId));
  });
  router.get('/:id', cached, async (req, res) => sendData(res, await topics.get(req.params.id)));
  return router;
}
