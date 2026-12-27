/** ADMIN-03: give somebody a role. Usage: npm run role -- person@example.com content_editor (while the app runs). */
import { spawnSync } from 'node:child_process';
import { readEnvFile, root, serviceEnv } from './env.mjs';

const env = readEnvFile();
if (!env) {
  console.error('There is no .env file yet. Run: npm run setup');
  process.exit(1);
}
const command = [`${root}services/api/src/commands/set-role.js`, ...process.argv.slice(2)];
const { status } = spawnSync(process.execPath, command, { env: serviceEnv('node', env), stdio: 'inherit' });
process.exit(status ?? 1);
