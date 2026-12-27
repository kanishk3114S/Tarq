/**
 * Writes the self-hosted fonts to public/fonts. Run once after changing a font package: `npm run fonts -w @tarq/web`.
 * Anek is instanced to one width and weight, which makes it small. Plex is copied untouched, because its licence
 * reserves the font name for unmodified files.
 */
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const out = new URL('../public/fonts/', import.meta.url);
await mkdir(out, { recursive: true });

const anek = [
  ['@fontsource-variable/anek-latin/files/anek-latin-latin-standard-normal.woff2', 'anek-latin.woff2'],
  [
    '@fontsource-variable/anek-devanagari/files/anek-devanagari-devanagari-standard-normal.woff2',
    'anek-devanagari.woff2',
  ],
];
for (const [source, name] of anek) {
  const font = await subsetFont(await readFile(require.resolve(source)), null, {
    targetFormat: 'woff2',
    keepAllGlyphs: true,
    variationAxes: { wght: 500, wdth: 104 },
  });
  await writeFile(new URL(name, out), font);
  console.log(name, font.length);
}

const copies = [
  ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-400-normal.woff2', 'plex-sans-400.woff2'],
  ['@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-500-normal.woff2', 'plex-sans-500.woff2'],
  [
    '@fontsource/ibm-plex-sans-devanagari/files/ibm-plex-sans-devanagari-devanagari-400-normal.woff2',
    'plex-devanagari-400.woff2',
  ],
  [
    '@fontsource/ibm-plex-sans-devanagari/files/ibm-plex-sans-devanagari-devanagari-500-normal.woff2',
    'plex-devanagari-500.woff2',
  ],
  ['@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2', 'plex-mono-500.woff2'],
  ['@fontsource-variable/anek-latin/LICENSE', 'OFL-anek.txt'],
  ['@fontsource/ibm-plex-sans/LICENSE', 'OFL-plex.txt'],
];
for (const [source, name] of copies) await copyFile(require.resolve(source), new URL(name, out));
