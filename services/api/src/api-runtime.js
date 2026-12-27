import { createServer } from 'node:http';
import { createApp } from './app.js';
import { createContainer } from './container.js';
import { createWakeups } from './platform/event-stream.js';
import { createBlockingRedis, createRedis } from './platform/redis.js';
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
    skeleton: container.skeleton,
  });
  const server = createServer(app);
  server.requestTimeout = 30_000;
  await new Promise((resolve, reject) => server.once('error', reject).listen(config.port, resolve));

  return {
    server,
    app,
    sse,
    container,
    async stop() {
      const closed = new Promise((resolve) => server.close(resolve));
      sse.closeAll();
      server.closeIdleConnections();
      await closed;
      await container.close();
    },
  };
}
