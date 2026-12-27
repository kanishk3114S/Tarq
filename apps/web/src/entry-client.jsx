import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './app/App.jsx';
import './styles/base.css';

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
