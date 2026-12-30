/** DATA-01: run before a release starts. Supports --dry-run and refuses local/unencrypted targets unless --allow-local. */
import { loadConfig } from '../platform/config.js';
import { connectDatabase } from '../platform/db.js';
import { MIGRATIONS, migrate } from '../platform/migrations.js';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const allowLocal = args.has('--allow-local');
const uri = loadConfig(process.env).mongodbUri;
const parsed = new URL(uri);
const isLocal = /^(127\.0\.0\.1|localhost|mongo)$/i.test(parsed.hostname);
const hasTls =
  parsed.protocol === 'mongodb+srv:' ||
  parsed.searchParams.get('tls') === 'true' ||
  parsed.searchParams.get('ssl') === 'true';

if (!allowLocal && (isLocal || !hasTls)) {
  process.stderr.write(
    'Refused: MONGODB_URI looks local or unencrypted. Use a TLS remote URI, or pass --allow-local on your computer.\n',
  );
  process.exit(1);
}

const db = await connectDatabase(uri);
try {
  if (dryRun) {
    const done = new Set(await db.collection('migrations').distinct('_id'));
    const pending = MIGRATIONS.map(({ id }) => id).filter((id) => !done.has(id));
    process.stdout.write(
      pending.length ? `Pending (dry run): ${pending.join(', ')}\n` : 'Nothing pending (dry run).\n',
    );
  } else {
    const ran = await migrate(db);
    process.stdout.write(ran.length ? `Done: ${ran.join(', ')}\n` : 'Nothing to do.\n');
  }
} finally {
  await db.close();
}
