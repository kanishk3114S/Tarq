import { lazy } from 'react';
import messages from '../messages/en.json';

/**
 * Public pages, each in its own chunk. The build turns every one of them into a real HTML file.
 * `module` is the key the build uses to find the chunk to preload.
 */
export const PUBLIC_PAGES = [
  {
    path: '/',
    module: 'src/features/landing/LandingPage.jsx',
    Page: lazy(() => import('../features/landing/LandingPage.jsx')),
  },
  {
    path: '/how-scoring-works',
    module: 'src/features/info/ScoringPage.jsx',
    Page: lazy(() => import('../features/info/ScoringPage.jsx')),
  },
  {
    path: '/about',
    module: 'src/features/info/AboutPage.jsx',
    Page: lazy(() => import('../features/info/AboutPage.jsx')),
  },
  {
    path: '/privacy',
    module: 'src/features/info/PrivacyPage.jsx',
    Page: lazy(() => import('../features/info/PrivacyPage.jsx')),
  },
  {
    path: '/terms',
    module: 'src/features/info/TermsPage.jsx',
    Page: lazy(() => import('../features/info/TermsPage.jsx')),
  },
];

/** Tools for us. `__DEV_PAGES__` is false in production builds, which removes these imports and their chunks. */
export const DEV_PAGES = __DEV_PAGES__
  ? [
      { path: '/dev/components', Page: lazy(() => import('../features/dev-components/ComponentsPage.jsx')) },
      { path: '/dev/skeleton', Page: lazy(() => import('../features/skeleton-check/SkeletonPage.jsx')) },
    ]
  : [];

/** @param {string} path */
export const metaFor = (path) => messages.meta[path] ?? messages.meta['404'];
