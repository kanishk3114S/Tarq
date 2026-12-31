import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createContainer } from './container.js';
import { reportAiLink } from './platform/ai-client.js';
import { createWakeups } from './platform/event-stream.js';
import { createBlockingRedis, createRedis } from './platform/redis.js';
import { startMetricsServer } from './platform/metrics-server.js';
import { createSse } from './platform/sse.js';

/** Start the public API. @param {{config: any, product: any, logger: import('pino').Logger}} context */
export async function startApi({ config, product, logger }) {
  const container = await createContainer({ config, product, logger });
  const cache = createRedis(config.redisCacheUrl, logger);
  container.onClose(() => cache.disconnect());
  const subscriber = createBlockingRedis(config.redisUrl, logger);
  container.onClose(() => subscriber.disconnect());
  const sse = createSse({
    events: container.events,
    wakeups: createWakeups(subscriber),
    limits: product.limits.events,
    logger,
  });

  const app = createApp({
    config,
    product,
    logger,
    cache,
    sse,
    checks: container.checks,
    services: container,
  });
  const server = createServer(app);
  server.requestTimeout = 30_000;
  await new Promise((resolve, reject) => server.once('error', reject).listen(config.port, resolve));

  // Only once deployed, where the address comes from the host and nothing else would say it is wrong.
  if (['staging', 'production'].includes(config.appEnv)) void reportAiLink({ ...config.ai, logger });

  const { metrics, gauges } = container;
  const numbers = await startMetricsServer({
    ...config.metrics,
    logger,
    render: async () => metrics.render([...(await gauges()), { name: 'sse_connections', value: sse.connections }]),
  });

  return {
    server,
    metricsPort: numbers.port,
    app,
    sse,
    container,
    async stop() {
      const closed = new Promise((resolve) => server.close(resolve));
      sse.closeAll();
      server.closeIdleConnections();
      await closed;
      await numbers.stop();
      await container.close();
    },
  };
}
