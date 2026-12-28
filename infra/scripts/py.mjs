/** Runs the ai service's own Python in its folder, the same way on every system. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pythonPath, readEnvFile, root, serviceEnv } from './env.mjs';

if (!existsSync(pythonPath)) {
  console.error('The Python environment is missing. Run: npm run setup');
  process.exit(1);
}
const args = process.argv.slice(2);
// Only the evaluation tools get the keys of the ai service. Tests and linters never see them.
const env = args[1] === 'app.evals' ? { ...serviceEnv('ai', readEnvFile() ?? {}), ...process.env } : process.env;
const { status } = spawnSync(pythonPath, args, { cwd: `${root}services/ai`, stdio: 'inherit', env });
process.exit(status ?? 1);
