/**
 * Runs npm scripts side by side and shows the output of those that fail.
 * `run.mjs a b` runs a and b together. `run.mjs --stages "a b" "c"` runs a and b, then c.
 */
import { spawn } from 'node:child_process';
import { root } from './env.mjs';

const args = process.argv.slice(2);
const stages = args[0] === '--stages' ? args.slice(1).map((stage) => stage.split(' ')) : [args];

const run = (name) =>
  new Promise((done) => {
    const started = Date.now();
    let output = '';
    const child = spawn(`npm run --silent ${name}`, {
      cwd: root,
      shell: true,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('close', (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`${code === 0 ? 'pass' : 'FAIL'}  ${name}  ${seconds}s`);
      // Nested runs already report line by line, so their lines are always shown.
      const lines = output.trim().split('\n');
      if (code !== 0) console.log(output.trim());
      else
        console.log(
          lines
            .filter((line) =>
              /^\s*(pass |Tests |Test Files|\d+ passed|=+ .*passed|\d+ skipped|\w[\w ]* check: )/.test(line),
            )
            .map((line) => `      ${line.trim()}`)
            .join('\n') || '      done',
        );
      done(code === 0);
    });
  });

let ok = true;
for (const stage of stages) {
  const results = await Promise.all(stage.map(run));
  ok &&= results.every(Boolean);
  if (!ok) break;
}
process.exit(ok ? 0 : 1);
