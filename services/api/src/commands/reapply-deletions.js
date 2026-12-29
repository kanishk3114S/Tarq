/**
 * PRD 53.5: after a backup was restored, delete again what people had deleted since. Run it before the api starts
 * (docs/runbooks/backup-restore.md). Usage: npm run deletions:reapply
 * It stops when the bucket has no recording at all. If that is right, add `-- --storage-may-be-empty`.
 */
import { createContainer } from '../container.js';
import { loadConfig } from '../platform/config.js';
import { createLogger } from '../platform/logger.js';
import { loadProductConfig } from '../platform/product-config.js';

const config = loadConfig(process.env);
const logger = createLogger({ service: 'reapply', level: 'warn' });
const container = await createContainer({ config, product: loadProductConfig(), logger });
try {
  const done = await container.reapplyDeletions({
    storageMayBeEmpty: process.argv.includes('--storage-may-be-empty'),
  });
  for (const [what, count] of Object.entries(done)) process.stdout.write(`${what.replaceAll('_', ' ')}: ${count}\n`);
} finally {
  await container.close();
}
