import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';
import { readWebConfig } from './src/lib/config.js';

const root = fileURLToPath(new URL('../../', import.meta.url));

export default defineConfig(({ mode }) => {
  // A build or dev server with missing or malformed public variables stops here, with the full list.
  const env = { ...loadEnv(mode, root, 'VITE_'), ...pickPublic(process.env) };
  if (mode === 'test') Object.assign(env, { VITE_API_BASE_URL: 'http://localhost:4000/api/v1', VITE_APP_ENV: 'local' });
  const config = readWebConfig(env);

  return {
    envDir: root,
    plugins: [react(), tailwindcss()],
    // Resolved to a literal at build time, so development pages are removed from production bundles (DS-01).
    define: { __DEV_PAGES__: JSON.stringify(config.appEnv !== 'production') },
    server: { port: 5173, strictPort: true, fs: { allow: [root] } },
    build: {
      target: ['chrome111', 'firefox128', 'safari16.4'],
      assetsInlineLimit: 0,
      manifest: true,
      sourcemap: false,
      // Only the 3D scene is larger, and it loads last. Real limits are in infra/scripts/size-budget.mjs.
      chunkSizeWarningLimit: 1100,
    },
    test: {
      environment: 'jsdom',
      include: ['test/**/*.test.{js,jsx}'],
      setupFiles: './test/setup.js',
    },
  };
});

const pickPublic = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => name.startsWith('VITE_')));
