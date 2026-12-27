import { Router } from 'express';
import { AppError } from '../../platform/errors.js';
import { sendData } from '../../platform/envelope.js';

const CACHE_MS = 1000;

/**
 * Liveness says the process answers. Readiness says its stores do. Neither names a dependency in public.
 * @param {{checks: Record<string, () => Promise<unknown>>, logger: import('pino').Logger, now?: () => number}} options
 */
export function healthRoutes({ checks, logger, now = Date.now }) {
  let cached = { at: -Infinity, result: Promise.resolve(true) };

  const run = async () => {
    const results = await Promise.allSettled(Object.values(checks).map((check) => check()));
    const failed = Object.keys(checks).filter((_, index) => results[index].status === 'rejected');
    if (failed.length > 0) logger.error({ event: 'health.not_ready', dependencies: failed });
    return failed.length === 0;
  };

  const router = Router();
  router.get('/live', (_req, res) => sendData(res, { status: 'ok' }));
  router.get('/ready', async (_req, res) => {
    if (now() - cached.at > CACHE_MS) cached = { at: now(), result: run() };
    if (!(await cached.result)) {
      throw new AppError('SERVICE_UNAVAILABLE', 'TARQ is starting or recovering. Try again in a minute.', {
        retryable: true,
      });
    }
    sendData(res, { status: 'ok' });
  });
  return router;
}
