/** Size of what the browser downloads first in the production build, against PRD 54.1. */
import { existsSync, readFileSync } from 'node:fs';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const web = new URL('../../apps/web/', import.meta.url);
if (!existsSync(new URL('.vite/dist-production.json', web))) {
  console.error('No production build found. Run: npm run build:production');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(new URL('.vite/dist-production.json', web), 'utf8'));

const collect = (keys) => {
  const scripts = new Set();
  const styles = new Set();
  const visit = (key) => {
    const chunk = manifest[key];
    if (!chunk || scripts.has(chunk.file)) return;
    scripts.add(chunk.file);
    chunk.css?.forEach((file) => styles.add(file));
    chunk.imports?.forEach(visit);
  };
  keys.forEach(visit);
  return { scripts: [...scripts], styles: [...styles] };
};
const measure = (files) =>
  files.reduce(
    (sum, file) => {
      const body = readFileSync(new URL(`dist-production/${file}`, web));
      return {
        gzip: sum.gzip + gzipSync(body, { level: 9 }).length,
        brotli: sum.brotli + brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }).length,
      };
    },
    { gzip: 0, brotli: 0 },
  );

const landing = collect(['index.html', 'src/features/landing/LandingPage.jsx']);
const shell = collect([
  'index.html',
  'src/features/account/AccountArea.jsx',
  'src/app/AppShell.jsx',
  'src/features/home/HomePage.jsx',
]);
const scene = Object.keys(manifest).filter((key) => key.endsWith('HeroScene.jsx'));
const already = new Set(landing.scripts);
const checks = [
  ['Landing JS, before 3D', landing.scripts, 150],
  ['Signed-in home JS', shell.scripts, 220],
  ['Landing CSS', landing.styles, 30],
  ...(scene.length
    ? [['3D scene, loaded later', collect(scene).scripts.filter((file) => !already.has(file)), 900]]
    : []),
];
let failed = false;
for (const [name, files, limit] of checks) {
  const { gzip, brotli } = measure(files);
  const over = gzip > limit * 1024;
  failed ||= over;
  console.log(
    `Size check: ${name}: ${(gzip / 1024).toFixed(1)} KB gzip, ${(brotli / 1024).toFixed(1)} KB brotli, limit ${limit} KB${over ? '  OVER' : ''}`,
  );
}
process.exit(failed ? 1 : 0);
