/** DATA-01: run in deployment, before the new version starts. Usage: npm run migrate */
import { loadConfig } from '../platform/config.js';
import { connectDatabase } from '../platform/db.js';
import { migrate } from '../platform/migrations.js';

const db = await connectDatabase(loadConfig(process.env).mongodbUri);
try {
  const ran = await migrate(db);
  process.stdout.write(ran.length ? `Done: ${ran.join(', ')}\n` : 'Nothing to do.\n');
} finally {
  await db.close();
}
