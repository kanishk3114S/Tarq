import { requestIdFrom } from '../platform/ids.js';

/**
 * Give every request an id and log how it ended (OBS-01, OBS-02). The route template is logged, never the raw URL.
 * @param {import('pino').Logger} logger
 * @param {(request: {method: string, route: string, status: number, ms: number}) => void} [measure]
 * @returns {import('express').RequestHandler}
 */
export const requestContext = (logger, measure) => (req, res, next) => {
  const requestId = requestIdFrom(req.get('x-request-id'));
  const startedAt = performance.now();
  res.locals.requestId = requestId;
  res.set('X-Request-Id', requestId);
  res.on('close', () => {
    const route = req.route ? `${req.baseUrl}${req.route.path}` : 'unmatched';
    const ms = Math.round(performance.now() - startedAt);
    measure?.({ method: req.method, route, status: res.statusCode, ms });
    logger.info({
      event: 'http.request',
      request_id: requestId,
      method: req.method,
      route,
      status: res.statusCode,
      duration_ms: ms,
      outcome: res.writableFinished ? (res.statusCode < 400 ? 'ok' : 'rejected') : 'disconnected',
    });
  });
  next();
};
