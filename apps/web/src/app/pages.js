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

/** Around signing in. The build writes an empty page with the right title for each, because they differ per person. */
export const AUTH_PAGES = [
  { path: '/register', Page: lazy(() => import('../features/account/RegisterPage.jsx')) },
  { path: '/login', Page: lazy(() => import('../features/account/LoginPage.jsx')) },
  { path: '/verify', Page: lazy(() => import('../features/account/VerifyPage.jsx')) },
  { path: '/forgot-password', Page: lazy(() => import('../features/account/ForgotPasswordPage.jsx')) },
  { path: '/unsubscribe', Page: lazy(() => import('../features/account/UnsubscribePage.jsx')) },
  { path: '/reset-password', Page: lazy(() => import('../features/account/ResetPasswordPage.jsx')) },
];

/** Everything behind the sign-in, below `/app`. */
export const APP_PAGES = [
  { path: '', Page: lazy(() => import('../features/home/HomePage.jsx')) },
  { path: 'onboarding', Page: lazy(() => import('../features/account/OnboardingPage.jsx')) },
  { path: 'settings/:section?', Page: lazy(() => import('../features/settings/SettingsPage.jsx')) },
  { path: 'debate/new', Page: lazy(() => import('../features/debates/SetupPage.jsx')) },
  { path: 'debate/:id', Page: lazy(() => import('../features/debates/DebatePage.jsx')) },
  { path: 'debate/:id/report', Page: lazy(() => import('../features/report/ReportPage.jsx')) },
  { path: 'debate/:id/replay', Page: lazy(() => import('../features/report/ReplayPage.jsx')) },
  { path: 'debate/:id/map', Page: lazy(() => import('../features/map/MapPage.jsx')) },
  { path: 'debate/:id/repair/:unit', Page: lazy(() => import('../features/repair/RepairPage.jsx')) },
  { path: 'history', Page: lazy(() => import('../features/debates/HistoryPage.jsx')) },
  { path: 'daily', Page: lazy(() => import('../features/daily/DailyPage.jsx')) },
  { path: 'progress', Page: lazy(() => import('../features/progress/ProgressPage.jsx')) },
];

/** For editors and admins, below `/admin`. Own chunks, so nobody else downloads them (ADMIN-02). */
export const ADMIN_PAGES = [
  { path: 'topics', Page: lazy(() => import('../features/admin/TopicsPage.jsx')) },
  { path: 'topics/:id', Page: lazy(() => import('../features/admin/TopicEditorPage.jsx')) },
  { path: 'daily', Page: lazy(() => import('../features/admin/DailyPlanPage.jsx')) },
  { path: 'users', Page: lazy(() => import('../features/admin/UsersPage.jsx')) },
  { path: 'users/:id', Page: lazy(() => import('../features/admin/UserPage.jsx')) },
  { path: 'reviews', Page: lazy(() => import('../features/admin/ReviewsPage.jsx')) },
  { path: 'reviews/:id', Page: lazy(() => import('../features/admin/ReviewPage.jsx')) },
  { path: 'jobs', Page: lazy(() => import('../features/admin/JobsPage.jsx')) },
  { path: 'spend', Page: lazy(() => import('../features/admin/SpendPage.jsx')) },
  { path: 'switches', Page: lazy(() => import('../features/admin/SwitchesPage.jsx')) },
  { path: 'evaluator', Page: lazy(() => import('../features/admin/EvaluatorPage.jsx')) },
];

/** Tools for us. `__DEV_PAGES__` is false in production builds, which removes these imports and their chunks. */
export const DEV_PAGES = __DEV_PAGES__
  ? [
      { path: '/dev/components', Page: lazy(() => import('../features/dev-components/ComponentsPage.jsx')) },
      { path: '/dev/skeleton', Page: lazy(() => import('../features/skeleton-check/SkeletonPage.jsx')) },
    ]
  : [];

/** Title and description. A page below `/app` or `/admin` without its own uses the nearest one above it. @param {string} path @returns {{title: string, description: string}} */
export function metaFor(path) {
  if (messages.meta[path]) return messages.meta[path];
  return /^\/(app|admin)\//.test(path) ? metaFor(path.slice(0, path.lastIndexOf('/'))) : messages.meta['404'];
}
