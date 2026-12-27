import express from 'express';
import { cors, securityHeaders } from './middleware/security.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { generalRateLimit } from './middleware/rate-limit.js';
import { requestContext } from './middleware/request-context.js';
import { healthRoutes } from './modules/health/routes.js';
import { createSkeletonController } from './modules/skeleton/controller.js';
import { skeletonRoutes } from './modules/skeleton/routes.js';

/**
 * Build the public API. Everything it needs is passed in, so tests can run it without a network port.
 */
export function createApp({ config, product, logger, checks, cache, skeleton, sse }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', ['staging', 'production'].includes(config.appEnv) ? 1 : false);
  app.set('query parser', 'simple');

  app.use(requestContext(logger));
  app.use(securityHeaders());
  app.use(cors(config.webOrigins));

  const api = express.Router();
  api.use('/health', healthRoutes({ checks, logger }));
  api.use(
    generalRateLimit({ redis: cache, perMinute: product.limits.api.requests_per_minute, prefix: 'rate:general:' }),
  );
  api.use(express.json({ limit: `${product.limits.api.json_body_kb}kb`, strict: true }));
  // The skeleton proves wiring with fake sentences. It must never exist in production.
  if (!config.isProduction) api.use('/skeleton', skeletonRoutes(createSkeletonController({ service: skeleton, sse })));

  app.use('/api/v1', api);
  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
