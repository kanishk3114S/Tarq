/**
 * Run one of `services/api/src/commands` with the settings of this computer, while the app runs.
 * `npm run role -- person@example.com content_editor` (ADMIN-03), `npm run migrate` (DATA-01), `npm run rebuild:statistics` (ANA-03).
 */
import { spawnSync } from 'node:child_process';
import { readEnvFile, root, serviceEnv } from './env.mjs';

const env = readEnvFile();
if (!env) {
  console.error('There is no .env file yet. Run: npm run setup');
  process.exit(1);
}
const [name, ...rest] = process.argv.slice(2);
const command = [`${root}services/api/src/commands/${name}.js`, ...rest];
const { status } = spawnSync(process.execPath, command, { env: serviceEnv('node', env), stdio: 'inherit' });
process.exit(status ?? 1);
