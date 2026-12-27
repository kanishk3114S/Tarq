import { Router } from 'express';
import { validateBody } from '../../middleware/validate.js';

/** @param {ReturnType<typeof import('./controller.js').createSkeletonController>} controller */
export function skeletonRoutes(controller) {
  const router = Router();
  router.post('/jobs', validateBody('skeleton-create-request'), controller.create);
  router.get('/jobs/:id', controller.get);
  router.get('/jobs/:id/events', controller.events);
  return router;
}
