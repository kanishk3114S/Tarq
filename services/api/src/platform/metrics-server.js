import { createServer } from 'node:http';

/**
 * Serves `/metrics` on a port of its own that no proxy leads to, so the public API has no such address (PRD 55).
 * Without METRICS_PORT there is none.
 * @param {{port: number | null, host: string, render: () => Promise<string>, logger: import('pino').Logger}} options
 * @returns {Promise<{port: number | null, stop: () => Promise<void>}>}
 */
export async function startMetricsServer({ port, host, render, logger }) {
  if (port === null) return { port, stop: async () => {} };
  const server = createServer(async (req, res) => {
    if (req.method !== 'GET' || req.url !== '/metrics') {
      res.writeHead(404).end();
      return;
    }
    try {
      const text = await render();
      res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4; charset=utf-8', 'cache-control': 'no-store' });
      res.end(text);
    } catch (error) {
      logger.error({ event: 'metrics.failed', err: error });
      res.writeHead(500).end();
    }
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(port, host, () => resolve(null)));
  return {
    port: /** @type {import('node:net').AddressInfo} */ (server.address()).port,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
