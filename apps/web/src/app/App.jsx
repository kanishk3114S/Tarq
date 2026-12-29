import { Component, Suspense, lazy, useEffect, useRef } from 'react';
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router';
import { TarqMark } from '../components/icons.jsx';
import { buttonClass } from '../components/ui/Button.jsx';
import { followPointer } from '../lib/pointer.js';
import messages from '../messages/en.json';
import { NotFoundPage } from './NotFoundPage.jsx';
import { ADMIN_PAGES, APP_PAGES, AUTH_PAGES, DEV_PAGES, PUBLIC_PAGES, metaFor } from './pages.js';

const AccountArea = lazy(() => import('../features/account/AccountArea.jsx'));
const AppShell = lazy(() => import('./AppShell.jsx'));

const { common, nav, crash } = messages;

/** Shows one honest screen if rendering fails, instead of a blank page. */
class CrashGuard extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  /** @param {unknown} error */
  componentDidCatch(error) {
    // Whoever listens gets it, and without an error tracker nobody does.
    window.dispatchEvent(new CustomEvent('tarq:crash', { detail: error }));
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="page-x flex flex-col items-start gap-4 py-24">
        <h1 className="display text-title">{crash.title}</h1>
        <p className="max-w-measure text-18 text-muted">{crash.text}</p>
        <button type="button" onClick={() => window.location.reload()} className={buttonClass()}>
          {crash.action}
        </button>
      </div>
    );
  }
}

/** On navigation: update the title, go to the top and move focus, so keyboard and screen reader users start in the new page. */
function useNavigationEffects() {
  const { pathname } = useLocation();
  const previous = useRef(pathname);
  useEffect(() => {
    document.title = metaFor(pathname).title;
    if (previous.current === pathname) return;
    previous.current = pathname;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const main = document.getElementById('main');
    // Unless the new page already put it into its only field.
    if (!main?.contains(document.activeElement)) main?.focus({ preventScroll: true });
  }, [pathname]);
}

/** Sits next to the page inside the same Suspense, so it marks the moment the page answers to input. Tests wait for it. */
function Ready() {
  useEffect(() => {
    document.documentElement.dataset.ready = 'true';
  }, []);
  return null;
}

const NAV_LINK =
  'motion-press inline-flex min-h-touch items-center rounded-full px-3 text-14 font-medium text-muted hover:text-text aria-[current=page]:text-text sm:px-4';

/** A bar of glass that stays in reach while the page moves under it. */
function Header() {
  return (
    <header className="page-x sticky top-0 z-sticky pt-3">
      <div className="glass rim shadow-rim flex items-center justify-between gap-2 rounded-full py-1 pl-4 pr-2">
        <Link
          to="/"
          aria-label={common.home}
          className="display -ml-2 inline-flex min-h-touch items-center gap-2 rounded-full px-2 text-20"
        >
          <TarqMark className="size-5" />
          {common.brand}
        </Link>
        <nav aria-label={nav.main} className="flex">
          <NavLink to="/how-scoring-works" className={NAV_LINK}>
            <span className="sm:hidden">{nav.scoringShort}</span>
            <span className="hidden sm:inline">{nav.scoring}</span>
          </NavLink>
          <NavLink to="/about" className={NAV_LINK}>
            {nav.about}
          </NavLink>
          <NavLink to="/login" className={NAV_LINK}>
            {nav.signIn}
          </NavLink>
        </nav>
      </div>
    </header>
  );
}

function Footer() {
  const links = [
    ['/how-scoring-works', nav.scoring],
    ['/about', nav.about],
    ['/privacy', nav.privacy],
    ['/terms', nav.terms],
  ];
  return (
    <footer className="mt-12 border-t border-hairline">
      <div className="page-x flex flex-col gap-4 py-8 md:flex-row md:items-center md:justify-between">
        <p className="text-14 text-muted">{nav.footerNote}</p>
        <nav aria-label={nav.footer}>
          <ul className="flex flex-wrap gap-x-6">
            {links.map(([to, label]) => (
              <li key={to}>
                <Link
                  to={to}
                  className="motion-press inline-flex min-h-touch items-center text-14 text-muted hover:text-text"
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}

/** Header, page and footer of everything outside the app. */
function PublicFrame() {
  return (
    <>
      <Header />
      <main id="main" tabIndex={-1} className="grow outline-none">
        <CrashGuard>
          <Suspense fallback={<div className="min-h-dvh" />}>
            <Outlet />
            <Ready />
          </Suspense>
        </CrashGuard>
      </main>
      <Footer />
    </>
  );
}

const routesOf = (pages) => pages.map(({ path, Page }) => <Route key={path} path={path} element={<Page />} />);

export function App() {
  useNavigationEffects();
  useEffect(followPointer, []);
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="fixed left-4 top-2 z-toast -translate-y-24 rounded-full bg-text px-5 py-3 font-medium text-canvas focus:translate-y-0"
      >
        {common.skip}
      </a>
      <CrashGuard>
        <Routes>
          <Route element={<PublicFrame />}>
            {routesOf([...PUBLIC_PAGES, ...DEV_PAGES])}
            <Route path="*" element={<NotFoundPage />} />
          </Route>
          <Route
            element={
              <Suspense fallback={<div className="min-h-dvh" />}>
                <AccountArea />
              </Suspense>
            }
          >
            <Route element={<PublicFrame />}>{routesOf(AUTH_PAGES)}</Route>
            <Route path="/app" element={<AppShell />}>
              {routesOf(APP_PAGES)}
              <Route path="*" element={<NotFoundPage />} />
            </Route>
            <Route path="/admin" element={<AppShell />}>
              <Route index element={<Navigate to="/admin/topics" replace />} />
              {routesOf(ADMIN_PAGES)}
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </CrashGuard>
    </div>
  );
}
