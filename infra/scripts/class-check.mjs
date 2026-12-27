/**
 * Finds class names that do nothing. Our theme only knows the design tokens, so `h-40` or `bg-red-500` compiles to
 * nothing without any warning. This asks Tailwind itself about every class in the web source (DS-02).
 */
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = new URL('../../apps/web/', import.meta.url);
const require = createRequire(new URL('package.json', web));
const { __unstable__loadDesignSystem: loadDesignSystem } = await import('tailwindcss');

const styles = fileURLToPath(new URL('src/styles/base.css', web));
const system = await loadDesignSystem(await readFile(styles, 'utf8'), {
  base: dirname(styles),
  loadStylesheet: async (id, base) => {
    const path = id.startsWith('.') ? join(base, id) : require.resolve(id);
    return { path, base: dirname(path), content: await readFile(path, 'utf8') };
  },
});
const folder = dirname(styles);
const sheets = (await readdir(folder)).filter((name) => name.endsWith('.css'));
const css = (await Promise.all(sheets.map((name) => readFile(join(folder, name), 'utf8')))).join('\n');
/** Plain CSS classes, and markers that only exist for other classes to look at. */
const own = new Set(['group', 'peer', ...Array.from(css.matchAll(/\.([a-z][\w-]*)/g), ([, name]) => name)]);

const problems = [];
let checked = 0;
const source = new URL('src/', web);
for (const entry of await readdir(source, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.jsx')) continue;
  const path = join(entry.parentPath, entry.name);
  const text = await readFile(path, 'utf8');
  const strings = [
    ...Array.from(text.matchAll(/className="([^"]*)"/g), ([, value]) => value),
    // Strings inside className={...}, cx(...) and lookup tables: judged only when they look like a class list.
    ...Array.from(text.matchAll(/'([^'\n]*)'/g), ([, value]) => value).filter(
      (value) =>
        /(^|\s)(-?[a-z]+(-[a-z0-9]+)+|[a-z-]+:[a-z-]+)(\s|$)/.test(value) &&
        !/[A-Z.,/]{2}|^\.|^[a-z]+$/.test(value) &&
        value.includes(' '),
    ),
    ...Array.from(text.matchAll(/className=\{`([^`]*)`\}/g), ([, value]) => value.replace(/\$\{[^}]*\}/g, ' ')),
  ];
  const classes = [...new Set(strings.flatMap((value) => value.split(/\s+/)).filter(Boolean))].filter(
    (name) => !own.has(name),
  );
  const compiled = system.candidatesToCss(classes);
  checked += classes.length;
  classes.forEach((name, index) => {
    if (compiled[index] === null) problems.push(`${path.slice(fileURLToPath(web).length)}: "${name}" does not exist`);
  });
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`Class check: ${checked} classes, all defined.`);
