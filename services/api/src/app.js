import express from 'express';
import { cors, securityHeaders } from './middleware/security.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { sendData } from './platform/envelope.js';
import { generalRateLimit } from './middleware/rate-limit.js';
import { requireUser } from './middleware/auth.js';
import { requestContext } from './middleware/request-context.js';
import { adminRoutes } from './modules/admin/routes.js';
import { SIGNALS } from './modules/alerts/signals.js';
import { authRoutes } from './modules/auth/routes.js';
import { debateRoutes } from './modules/debates/routes.js';
import { practiceRoutes } from './modules/practice/routes.js';
import { analyticsRoutes, notificationRoutes } from './modules/progress/routes.js';
import { recordingRoutes, roomRoutes } from './modules/rooms/routes.js';
import { healthRoutes } from './modules/health/routes.js';
import { createSkeletonController } from './modules/skeleton/controller.js';
import { skeletonRoutes } from './modules/skeleton/routes.js';
import { topicRoutes } from './modules/topics/routes.js';
import { presentUser } from './modules/users/profile.js';
import { userRoutes } from './modules/users/routes.js';

/** Every request counts for the alerts. An event stream is open for minutes on purpose, so its time says nothing. */
const measured =
  ({ metrics, signals }) =>
  ({ method, route, status, ms }) => {
    metrics.count('http_requests', { method, route, status });
    if (!route.endsWith('/events')) metrics.time('http', { method, route }, ms);
    signals.note(SIGNALS.requests);
    if (status >= 500 && !route.includes('/health/')) signals.note(SIGNALS.broken);
  };

/**
 * Build the public API. Everything it needs is passed in, so tests can run it without a network port.
 */
export function createApp({ config, product, logger, checks, cache, services, sse }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxyHops || false);
  app.set('country header', config.countryHeader);
  app.set('query parser', 'simple');
  app.set('secure cookies', config.secureCookies);

  app.use(requestContext(logger, measured(services)));
  app.use(securityHeaders());
  app.use(cors(config.webOrigins));

  const api = express.Router();
  api.use('/health', healthRoutes({ checks, workerAlive: services.workerAlive, logger }));
  api.use(
    generalRateLimit({
      redis: cache,
      perMinute: product.limits.api.requests_per_minute,
      prefix: 'rate:general:',
      userOf: services.auth.sessions.identify,
    }),
  );
  api.use(express.json({ limit: `${product.limits.api.json_body_kb}kb`, strict: true }));
  // The skeleton proves wiring with fake sentences. It must never exist in production.
  if (!config.isProduction)
    api.use('/skeleton', skeletonRoutes(createSkeletonController({ service: services.skeleton, sse })));

  // Everything after this line may ask what is switched on without waiting.
  api.use(async (_req, _res, next) => {
    await services.switches.fresh();
    next();
  });
  const { auth: authLimits, account: accountLimits } = product.limits;
  const present = (user) => presentUser(user, accountLimits.username_change_days);
  const { auth, users, avatars, account, topics, debates, history, quotas } = services;
  api.use('/auth', authRoutes({ auth, config, presentUser: present, accessSeconds: authLimits.access_minutes * 60 }));
  api.use(
    '/users/me',
    userRoutes({
      sessions: auth.sessions,
      users,
      avatars,
      account,
      exports: services.exports,
      quotas,
      recordings: services.recordings,
      presentUser: present,
      avatarMb: accountLimits.avatar_mb,
    }),
  );

  api.use('/topics', topicRoutes({ sessions: auth.sessions, topics }));
  const { modes } = services.switches;
  api.use('/debates', roomRoutes({ services, sse, modes }));
  api.use('/recordings', recordingRoutes(services));
  api.use('/analytics', analyticsRoutes(services));
  api.use('/notifications', notificationRoutes(services));
  api.use('/', practiceRoutes(services));
  api.use('/debates', debateRoutes({ sessions: auth.sessions, debates, history, modes }));

  api.get('/dashboard', requireUser(auth.sessions), async (_req, res) => {
    sendData(res, await services.dashboard(res.locals.user, res.locals.requestId));
  });
  const { admin_step_up_hours: stepUpHours } = authLimits;
  api.use(
    '/admin',
    adminRoutes({
      sessions: auth.sessions,
      account,
      editor: services.topicEditor,
      practice: services.practice,
      stepUpHours,
      services,
    }),
  );

  app.use('/api/v1', api);
  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
