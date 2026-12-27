/** Runs the ai service's own Python in its folder, the same way on every system. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { pythonPath, root } from './env.mjs';

if (!existsSync(pythonPath)) {
  console.error('The Python environment is missing. Run: npm run setup');
  process.exit(1);
}
const { status } = spawnSync(pythonPath, process.argv.slice(2), { cwd: `${root}services/ai`, stdio: 'inherit' });
process.exit(status ?? 1);
