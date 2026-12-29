import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './app/App.jsx';
import { readWebConfig } from './lib/config.js';
import { restoreLook } from './lib/look.js';
import './styles/base.css';

restoreLook();

// Nothing is loaded or sent unless this build names an error tracker (OBS-04).
if (import.meta.env.VITE_ERROR_TRACKER_DSN)
  void import('./lib/error-reporter.js').then(({ startErrorReporter }) =>
    startErrorReporter(readWebConfig(import.meta.env)),
  );

const root = /** @type {HTMLElement} */ (document.getElementById('root'));
const app = (
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>
);

// Public pages arrive as finished HTML. Development pages and the dev server start from an empty root.
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);
