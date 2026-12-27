/** Builds the web app with production settings and checks what must and must not be in it (DS-01, SEC-05, LAND-08). */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { root } from './env.mjs';

const { VITE_API_BASE_URL = 'https://api.tarq.example/api/v1', VITE_RELEASE = 'local' } = process.env;
execSync('npm run --silent build -w @tarq/web', {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, OUT_DIR: 'dist-production', VITE_APP_ENV: 'production', VITE_API_BASE_URL, VITE_RELEASE },
});
const dist = `${root}apps/web/dist-production/`;
const files = readdirSync(dist, { recursive: true }).filter((file) => /\.(js|css|html|json)$/.test(file));
const problems = [];
for (const file of files) {
  if (/dev|component|skeleton/i.test(file)) problems.push(`${file} looks like a development page`);
  const text = readFileSync(`${dist}${file}`, 'utf8');
  if (/Walking skeleton|\/dev\/(components|skeleton)/.test(text)) problems.push(`${file} contains a development page`);
  if (/localhost|127\.0\.0\.1/.test(text) && !file.includes('index-')) problems.push(`${file} points at this computer`);
  if (/react-dom[\w.-]*development|Download the React DevTools/.test(text))
    problems.push(`${file} contains the development build of React`);
  if (/_SECRET|_API_KEY|HMAC/.test(text)) problems.push(`${file} names a server secret`);
}
for (const page of ['index', 'how-scoring-works/index', 'about/index', 'privacy/index', 'terms/index', '404']) {
  const file = `${dist}${page}.html`;
  if (!existsSync(file)) {
    problems.push(`${page}.html is missing`);
    continue;
  }
  const html = readFileSync(file, 'utf8');
  if (
    !/<h1[^>]*>[\s\S]+?<\/h1>/.test(html) ||
    !/<title>[^<]{10,}<\/title>/.test(html) ||
    !/name="description" content="[^"]{20,}"/.test(html)
  )
    problems.push(`${page}.html has no heading, title or description`);
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Production check: ${files.length} files, no development pages, every public page is real HTML.`);
