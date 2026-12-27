import { StrictMode } from 'react';
import { prerender } from 'react-dom/static';
import { StaticRouter } from 'react-router';
import { App } from './app/App.jsx';
import { AUTH_PAGES, PUBLIC_PAGES, metaFor } from './app/pages.js';

export const pages = [...PUBLIC_PAGES.map(({ path, module }) => ({ path, module })), { path: '/404', module: null }];
export const accountPages = [...AUTH_PAGES.map(({ path }) => path), '/app', '/admin'];
export { metaFor };

/** @param {string} path @returns {Promise<string>} the page as HTML, with every lazy part already in place */
export async function render(path) {
  const { prelude } = await prerender(
    <StrictMode>
      <StaticRouter location={path}>
        <App />
      </StaticRouter>
    </StrictMode>,
    // Large parts would otherwise be sent out of order with inline scripts, which our security policy blocks.
    {
      progressiveChunkSize: Number.POSITIVE_INFINITY,
      onError: (error) => {
        throw error;
      },
    },
  );
  return new Response(prelude).text();
}
