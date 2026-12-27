import { readdirSync, readFileSync, statSync } from 'node:fs';
import { root } from './env.mjs';

const SKIP = new Set([
  'node_modules',
  '.git',
  '.venv',
  'dist',
  'dist-ssr',
  '.vite',
  '__pycache__',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  'test-results',
  'playwright-report',
  '.lighthouse',
  '.playwright-mcp',
  '.hypothesis',
  'coverage',
  '.claude',
]);

/** Every project file except generated ones, with forward slashes. */
export function projectFiles(folder = '') {
  return readdirSync(`${root}${folder}`, { withFileTypes: true }).flatMap((entry) => {
    const path = `${folder}${entry.name}`;
    if (entry.isDirectory())
      return SKIP.has(entry.name) || entry.name.startsWith('dist-') ? [] : projectFiles(`${path}/`);
    return [path];
  });
}
export const read = (path) => readFileSync(`${root}${path}`, 'utf8');
export const size = (path) => statSync(`${root}${path}`).size;
