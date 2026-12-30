/**
 * Run one of `services/api/src/commands` with the settings of this computer, while the app runs.
 * `npm run role -- person@example.com content_editor` (ADMIN-03), `npm run migrate` (DATA-01), `npm run rebuild:statistics` (ANA-03).
 * With `--file=.env.staging.local` it works on the database named in that file, not on the one of this computer.
 */
import { spawnSync } from 'node:child_process';
import { readEnvFile, root, serviceEnv } from './env.mjs';

const args = process.argv.slice(2);
const file = args.find((item) => item.startsWith('--file='))?.slice('--file='.length);
const env = readEnvFile(file);
if (!env) {
  console.error(file ? `There is no file ${file}.` : 'There is no .env file yet. Run: npm run setup');
  process.exit(1);
}
// On Vercel a binding fills this in, so the file leaves it empty. No command talks to the ai service.
if (file && !env.AI_SERVICE_URL) env.AI_SERVICE_URL = 'http://ai:8080';
const [name, ...rest] = args.filter((item) => !item.startsWith('--file='));
const command = [`${root}services/api/src/commands/${name}.js`, ...rest];
const { status } = spawnSync(process.execPath, command, { env: serviceEnv('node', env), stdio: 'inherit' });
process.exit(status ?? 1);
