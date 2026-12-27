/** Client build, server build, then real HTML for every public page. `OUT_DIR` keeps builds for different targets apart. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

// The local .env says NODE_ENV=development for the services, and Vite would build a development React from it.
process.env.NODE_ENV = 'production';

const root = fileURLToPath(new URL('../', import.meta.url));
const outDir = process.env.OUT_DIR ?? 'dist';
await build({ root, build: { outDir, emptyOutDir: true }, logLevel: 'warn' });
await build({
  root,
  build: { outDir: `${outDir}-ssr`, emptyOutDir: true, ssr: 'src/entry-server.jsx' },
  logLevel: 'warn',
});
execFileSync(process.execPath, ['scripts/prerender.mjs'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, OUT_DIR: outDir },
});
