import { ConfigError, loadConfig } from './platform/config.js';
import { createLogger } from './platform/logger.js';
import { loadProductConfig, withOpenModes } from './platform/product-config.js';

const SHUTDOWN_LIMIT_MS = 60_000;

/**
 * Shared start and stop for both entry points: check configuration, start, then stop cleanly on a signal (PRD 54.3).
 * @param {string} service
 * @param {(context: {config: any, product: any, logger: import('pino').Logger}) => Promise<{stop: () => Promise<void>}>} start
 * @param {{shutdownLimitMs?: number}} [options]
 */
export async function runProcess(service, start, { shutdownLimitMs = SHUTDOWN_LIMIT_MS } = {}) {
  let config;
  let product;
  try {
    config = loadConfig(process.env);
    product = withOpenModes(loadProductConfig(), config.openModes);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${service} did not start. ${error.message}\n`);
    process.exit(1);
  }
  const logger = createLogger({ service, level: config.logLevel, release: config.release });
  const die = (event) => (error) => {
    logger.fatal({ event, err: error });
    process.exit(1);
  };
  process.on('uncaughtException', die('process.uncaught_exception'));
  process.on('unhandledRejection', die('process.unhandled_rejection'));

  let running;
  try {
    running = await start({ config, product, logger });
  } catch (error) {
    die('process.start_failed')(error);
    return;
  }
  logger.info({ event: 'process.started', app_env: config.appEnv });

  let stopping = false;
  const stop = async (signal) => {
    if (stopping) return;
    stopping = true;
    logger.info({ event: 'process.stopping', signal });
    setTimeout(() => die('process.stop_timed_out')(new Error('Shutdown took too long')), shutdownLimitMs).unref();
    await running.stop();
    logger.info({ event: 'process.stopped' });
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
