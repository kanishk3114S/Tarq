/** After `vite build`: write each public page as a real HTML file, then remove the build-only files. */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = process.env.OUT_DIR ?? 'dist';
const dist = new URL(`../${outDir}/`, import.meta.url);
const ssr = new URL(`../${outDir}-ssr/`, import.meta.url);
const { pages, accountPages, render, metaFor } = await import(new URL('entry-server.js', ssr).href);
const template = await readFile(new URL('index.html', dist), 'utf8');
const manifest = JSON.parse(await readFile(new URL('.vite/manifest.json', dist), 'utf8'));
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');

const chunksOf = (key, seen = new Set()) => {
  const chunk = manifest[key];
  if (!chunk || seen.has(chunk.file)) return seen;
  seen.add(chunk.file);
  for (const next of chunk.imports ?? []) chunksOf(next, seen);
  return seen;
};
const entryChunks = chunksOf('index.html');

for (const { path, module } of pages) {
  const html = await render(path);
  if (/<script|<template/i.test(html))
    throw new Error(`${path} contains inline scripts, which the security policy blocks`);
  if (!html.includes('<h1')) throw new Error(`${path} rendered without a heading`);
  const { title, description } = metaFor(path);
  const preload = module ? [...chunksOf(module)].filter((file) => !entryChunks.has(file)) : [];
  const head = [
    `<meta name="description" content="${escape(description)}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    '<meta property="og:type" content="website" />',
    ...(path === '/404' ? ['<meta name="robots" content="noindex" />'] : []),
    ...preload.map((file) => `<link rel="modulepreload" crossorigin href="/${file}" />`),
  ].join('\n    ');
  const page = template
    .replace(/<title>.*<\/title>/, () => `<title>${escape(title)}</title>`)
    .replace('<!--app-head-->', () => head)
    .replace('<!--app-html-->', () => html);
  const file = new URL(path === '/' ? 'index.html' : path === '/404' ? '404.html' : `.${path}/index.html`, dist);
  await mkdir(dirname(fileURLToPath(file)), { recursive: true });
  await writeFile(file, page);
  console.log(`${path} ${(page.length / 1024).toFixed(1)} KB`);
}
// Pages that differ per person: an empty root with the right title, never listed by search engines.
for (const path of accountPages) {
  const page = template
    .replace(/<title>.*<\/title>/, () => `<title>${escape(metaFor(path).title)}</title>`)
    .replace('<!--app-head-->', '<meta name="robots" content="noindex" />')
    .replace('<!--app-html-->', '');
  const file = new URL(`.${path}/index.html`, dist);
  await mkdir(dirname(fileURLToPath(file)), { recursive: true });
  await writeFile(file, page);
}
if (Object.keys(manifest).some((key) => key.startsWith('src/features/dev-components'))) {
  await writeFile(
    new URL('dev.html', dist),
    template.replace('<!--app-head-->', '<meta name="robots" content="noindex" />').replace('<!--app-html-->', ''),
  );
}
await mkdir(new URL('../.vite/', import.meta.url), { recursive: true });
await writeFile(new URL(`../.vite/${outDir}.json`, import.meta.url), JSON.stringify(manifest));
await rm(new URL('.vite/', dist), { recursive: true });
await rm(ssr, { recursive: true });
