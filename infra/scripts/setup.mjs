/** First run: a local .env with random secrets, and the Python environment. Safe to run again.
 * `--env-only` stops after the first, for Docker. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fillSecrets, pythonPath, root } from './env.mjs';

if (existsSync(`${root}.env`)) {
  console.log('.env exists, left as it is.');
} else {
  writeFileSync(`${root}.env`, await fillSecrets(readFileSync(`${root}.env.example`, 'utf8')), { mode: 0o600 });
  console.log('.env created with random local secrets.');
}

if (process.argv.includes('--env-only')) process.exit(0);

/** False when there is none, and also when an earlier setup was interrupted half way. */
const pythonWorks = () => {
  try {
    execFileSync(pythonPath, ['-m', 'pip', '--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
if (!pythonWorks()) {
  const candidates = [
    ['py', ['-3.12']],
    ['python3.12', []],
    ['python3', []],
    ['python', []],
  ];
  const found = candidates.find(([command, args]) => {
    try {
      return execFileSync(command, [...args, '--version'], { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .startsWith('Python 3.12');
    } catch {
      return false;
    }
  });
  if (!found) {
    console.error('Python 3.12 is needed for the ai service: https://www.python.org/downloads/');
    process.exit(1);
  }
  execFileSync(found[0], [...found[1], '-m', 'venv', '--clear', `${root}services/ai/.venv`], { stdio: 'inherit' });
}
execFileSync(
  pythonPath,
  ['-m', 'pip', 'install', '--quiet', '--disable-pip-version-check', '-r', 'requirements-dev.txt'],
  { stdio: 'inherit', cwd: `${root}services/ai` },
);
console.log('Python packages are ready. Next: npm run dev');
