/** Project rules that no linter knows. Each one names the requirement it guards. */
import { MONGODB_VERSION } from './versions.mjs';
import { projectFiles, read } from './files.mjs';

const files = projectFiles();
const problems = [];
const code = (folder, pattern) => files.filter((file) => file.startsWith(folder) && pattern.test(file));
/** Report every file in which the pattern appears. */
const forbid = (list, pattern, reason) => {
  for (const file of list) {
    const match = pattern.exec(read(file));
    if (match) problems.push(`${file}: ${reason} (${match[0].trim().slice(0, 60)})`);
  }
};

const web = code('apps/web/src/', /\.(jsx?|json|css)$/);
const node = code('services/api/src/', /\.js$/);
const python = code('services/ai/app/', /\.py$/);

// Section 4: JavaScript only, no ORM besides Mongoose.
for (const file of files)
  if (/\.tsx?$|(^|\/)(tsconfig.*\.json|schema\.prisma)$/.test(file))
    problems.push(`${file}: this project uses JavaScript and Mongoose`);
for (const file of files.filter((name) => name.endsWith('package.json'))) {
  const { dependencies = {}, devDependencies = {} } = JSON.parse(read(file));
  for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
    if (!name.startsWith('@tarq/') && !/^\d+\.\d+\.\d+$/.test(version))
      problems.push(`${file}: ${name} is not pinned (${version})`);
    if (/^(@?prisma|typeorm|sequelize|typescript$)/.test(name)) problems.push(`${file}: ${name} is not allowed`);
  }
}

if (!/^ignore-scripts=true$/m.test(read('.npmrc'))) problems.push('.npmrc: install scripts must stay off');

// Copy and output safety.
forbid(web, /AI[- ]powered/i, 'a phrase the product never uses');
forbid(web, /dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML|document\.write/, 'raw HTML (AI-05)');
forbid([...web, ...node], /(?<![.\w])eval\(|new Function\(/, 'code built from text');
forbid(web, /\p{Extended_Pictographic}/u, 'an emoji in the interface');
// Gradients and blur belong to the two materials in src/styles (ADR-0026), and a gradient never mixes the two sides (D-18).
const DECORATION = /(linear|radial|conic)-gradient|\bbg-(gradient|linear|radial|conic)|backdrop-(blur|filter)/;
const styles = web.filter((file) => file.startsWith('apps/web/src/styles/'));
forbid(
  web.filter((file) => !styles.includes(file)),
  DECORATION,
  'gradients and blur are written in src/styles only (ADR-0026)',
);
forbid(styles, /conic-gradient|hue-rotate/, 'a decoration the design rules out (ADR-0026)');
forbid(
  styles,
  /gradient\([^;]*--color-(for[^;]*--color-against|against[^;]*--color-for)/,
  'a gradient that mixes the two sides (D-18)',
);

// Section 34: who owns what.
forbid(web, /from '.*(services\/|infra\/)/, 'the web app reaches into another service');
forbid(node, /from '.*(apps\/web|services\/ai)/, 'the api reaches into another service');
// The opponent's short memory lives in a database of its own (CKPT-01), and this is the only file that opens it.
const isMemory = (path) => path.endsWith('app/duo/memory.py');
forbid(
  python.filter((path) => !isMemory(path)),
  /\b(pymongo|motor)\b/,
  'only app/duo/memory.py talks to a database (CKPT-01)',
);
forbid(
  python,
  /\.(insert_one|insert_many|update_one|update_many|delete_one|delete_many)\(/,
  'Python never writes app collections (AI-03)',
);
forbid(
  node,
  /\b(api\.openai\.com|api\.anthropic\.com|api\.groq\.com|generativelanguage\.googleapis|api\.deepgram\.com|api\.sarvam\.ai)/,
  'providers are called from the ai service only',
);
forbid([...node, ...web], /console\.(log|info|debug)\(/, 'logs go through the logger (OBS-01)');

// SPEECH-02: how somebody speaks never reaches a score. One file wires the two together, and nothing else may import it.
const SPEECH = 'services/api/src/modules/speech/';
const WIRING = 'services/api/src/modules/debates/index.js';
forbid(
  node.filter((path) => !path.startsWith(SPEECH) && path !== WIRING),
  /(from|import\()\s*['"][^'"]*\/speech\/|(?<![\w'"/])speech\.of\((?!res\.locals)/,
  'nothing imports speech measures, least of all what scores (SPEECH-02)',
);
forbid(
  node.filter((path) => path.startsWith(SPEECH)),
  /from '\.\.\/(?!\.\.\/platform)/,
  'speech measures stand alone (SPEECH-02)',
);
forbid(
  python.filter((path) => /\/app\/(evaluation|scoring|prompts)\//.test(path)),
  /^\s*(from|import)\s+[\w.]*\b(speech|fillers?|prosody)\b/m,
  'the evaluator knows nothing about how somebody speaks (SPEECH-02)',
);
for (const name of ['evaluation-request', 'repair-request', 'fairness-request'])
  forbid(
    [`packages/contracts/schemas/${name}.schema.json`],
    /"(pace|words_per_minute|wpm|fillers?|pauses|speaking_ms|repeats)"/,
    'a judge is never told how somebody speaks (SPEECH-02)',
  );

// Test files run side by side. Two on one Redis database take each other's jobs.
const redisOwners = new Map();
for (const file of files.filter((name) => /^services\/api\/test\/.*\.test\.js$/.test(name)))
  for (const [, index] of read(file).matchAll(/\b(?:startAccounts|createContext)\((\d+)/g)) {
    const owner = redisOwners.get(index) ?? file;
    if (owner !== file) problems.push(`${file}: Redis database ${index} belongs to ${owner}`);
    redisOwners.set(index, owner);
  }

// docker-compose.yml: the ai service stays private and versions agree.
const compose = read('docker-compose.yml');
const ai = /\n {2}ai:\n([\s\S]*?)\n {2}api:/.exec(compose)?.[1] ?? '';
if (!ai || /\bports:|\bexpose:/.test(ai))
  problems.push('docker-compose.yml: the ai service must not publish a port (AI-02)');
if (!compose.includes(`image: mongo:${MONGODB_VERSION}`))
  problems.push('docker-compose.yml: MongoDB differs from infra/scripts/versions.mjs');
for (const [, image] of compose.matchAll(/image: (\S+)/g))
  if (!/:[\w.-]*\d/.test(image) || image.endsWith(':latest'))
    problems.push(`docker-compose.yml: ${image} is not pinned`);
for (const file of files.filter((name) => /(^|\/)Dockerfile(\.\w+)?$/.test(name))) {
  const text = read(file);
  if (!/^USER (?!root)/m.test(text)) problems.push(`${file}: runs as root`);
  for (const [, image] of text.matchAll(/^FROM (\S+)/gm))
    if (
      image.includes(':')
        ? image.endsWith(':latest')
        : !new RegExp(`AS ${image}\\b`, 'i').test(text) && image !== 'scratch'
    )
      problems.push(`${file}: ${image} is not pinned`);
}

// Every variable compose hands to the ai service is described in .env.example.
const example = read('.env.example');
for (const [, name] of compose.matchAll(/\$\{([A-Z_]+)/g))
  if (!new RegExp(`^${name}=`, 'm').test(example)) problems.push(`.env.example: ${name} is missing`);
for (const [, name, value] of example.matchAll(/^(\w*(?:SECRET|PEPPER|HMAC_KEY|JOB_PAYLOAD_KEY|API_KEY)\w*)=(.*)$/gm))
  if (value && value !== 'CHANGE_ME' && !/local/.test(value))
    problems.push(`.env.example: ${name} has a real looking value`);

// Workflows: pinned by commit, no write access by default.
for (const file of files.filter((name) => name.startsWith('.github/workflows/'))) {
  const text = read(file);
  for (const [, action] of text.matchAll(/uses: (\S+)/g))
    if (!/@[0-9a-f]{40}$/.test(action)) problems.push(`${file}: ${action} is not pinned to a commit`);
  if (!/^permissions:\n {2}contents: read$/m.test(text)) problems.push(`${file}: permissions must be read only`);
}

// Documents that must exist, and stay short enough to be read.
for (const file of ['AGENTS.md', 'README.md', 'docs/PRD.md', 'docs/runbooks/secret-rotation.md'])
  if (!files.includes(file)) problems.push(`${file} is missing`);
if (files.includes('PRD.md') && files.includes('docs/PRD.md') && read('PRD.md') !== read('docs/PRD.md'))
  problems.push('PRD.md and docs/PRD.md differ. docs/PRD.md is the one to edit; copy it over the other');
if (files.includes('AGENTS.md') && read('AGENTS.md').split('\n').length >= 200)
  problems.push('AGENTS.md has 200 lines or more');
// Every relative link in our own documents leads to a file.
for (const file of files.filter((name) => name.endsWith('.md') && !/PRD\.md$|^CLAUDE\.md$/.test(name))) {
  for (const [, target] of read(file).matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)) {
    const path = new URL(target, `file:///${file}`).pathname.slice(1);
    if (!files.some((name) => name === decodeURI(path) || name.startsWith(`${decodeURI(path).replace(/\/$/, '')}/`)))
      problems.push(`${file}: ${target} leads nowhere`);
  }
}

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Static check: ${files.length} files follow the project rules.`);
