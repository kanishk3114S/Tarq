import { Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router';
import {
  DebateIcon,
  HistoryIcon,
  HomeIcon,
  PersonIcon,
  ProgressIcon,
  TarqMark,
  TopicsIcon,
} from '../components/icons.jsx';
import { buttonClass } from '../components/ui/Button.jsx';
import { ErrorState, Loading, Skeleton } from '../components/ui/display.jsx';
import { Ambient } from '../components/ui/InteractiveSurface.jsx';
import { cx } from '../lib/cx.js';
import { errorText } from '../lib/errors.js';
import app from '../messages/app.en.json';
import messages from '../messages/en.json';
import { Bell } from '../features/notifications/Bell.jsx';
import { UserAvatar } from '../features/account/UserAvatar.jsx';
import { useSettings } from '../features/settings/useSettings.js';
import { useSession } from './session-context.js';

const { common, nav, errors } = app;

const PLACES = [
  { to: '/app', label: nav.home, Icon: HomeIcon, end: true },
  { to: '/app/debate/new', label: nav.debate, Icon: DebateIcon },
  { to: '/app/history', label: nav.history, Icon: HistoryIcon },
  { to: '/app/progress', label: nav.progress, Icon: ProgressIcon },
  { to: '/app/settings', label: nav.profile, Icon: PersonIcon },
];
/** Only editors and admins see this one. The server decides what they may do there. */
const ADMIN = { to: '/admin/topics', within: '/admin', label: nav.admin, Icon: TopicsIcon };
const EDITORS = ['content_editor', 'admin'];

const subscribe = (notify) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};
export const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);

/** The place a page belongs to, or -1 for a page that has none, such as one debate. */
const placeOf = (places, pathname) =>
  places.findIndex(({ to, end, within = to }) => pathname === to || (!end && pathname.startsWith(`${within}/`)));

/** The way around: glass that floats beside the page, or above its bottom edge where a thumb reaches it (PRD 29). */
function Places({ role, pathname }) {
  const places = EDITORS.includes(role) ? [...PLACES, ADMIN] : PLACES;
  const index = placeOf(places, pathname);
  return (
    <nav
      aria-label={nav.main}
      className="dock-gap pointer-events-none fixed inset-x-0 bottom-0 z-dock px-2 md:sticky md:inset-x-auto md:top-0 md:h-dvh md:w-figure-md md:shrink-0 md:py-3 md:pl-3 md:pr-0"
    >
      <div className="glass rim pointer-events-auto mx-auto w-full max-w-measure rounded-panel p-1 shadow-float md:flex md:h-full md:flex-col md:overflow-y-auto md:p-3">
        <Link
          to="/app"
          aria-label={messages.common.home}
          className="display mb-5 hidden min-h-touch items-center gap-2 rounded-control px-3 text-20 md:inline-flex"
        >
          <TarqMark className="size-5" />
          {messages.common.brand}
        </Link>
        <div
          className="places"
          data-none={index < 0 ? '' : undefined}
          style={{ '--count': places.length, '--index': Math.max(0, index) }}
        >
          <span aria-hidden="true" className="places-marker" />
          {places.map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className="motion-press group relative flex h-12 min-w-0 flex-col items-center justify-center rounded-inner text-12 text-muted hover:text-text active:scale-97 aria-[current=page]:text-text md:flex-row md:justify-start md:gap-3 md:px-3 md:text-16"
            >
              <Icon className="motion-spring size-5 shrink-0 group-aria-[current=page]:scale-110" />
              {label}
            </NavLink>
          ))}
        </div>
      </div>
    </nav>
  );
}

export const Waiting = () => (
  <Loading label={common.loading}>
    <div className="page-x flex flex-col gap-4 py-12">
      <Skeleton className="h-10 w-full max-w-narrow" />
      <Skeleton className="h-figure-sm w-full" />
    </div>
  </Loading>
);

/** Shown before it is known who somebody is, so it needs no name. */
function Unreachable({ session, error }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="page-x py-24">
      <h1 className="sr-only">{messages.common.brand}</h1>
      <ErrorState
        title={errors.title}
        text={errorText(error)}
        retryLabel={messages.common.retry}
        retrying={busy}
        requestId={error?.requestId}
        requestIdLabel={messages.common.requestId}
        onRetry={async () => {
          setBusy(true);
          await session.start();
          setBusy(false);
        }}
      />
    </div>
  );
}

/** Everything behind the sign-in: who may be here, the way around, and the page. */
export default function AppShell() {
  const { status, user, error, left, session } = useSession();
  const location = useLocation();
  const online = useOnline();
  useEffect(() => {
    if (status === 'in') document.documentElement.dataset.ready = 'true';
  }, [status]);

  if (status === 'starting') return <Waiting />;
  if (status === 'unreachable') return <Unreachable session={session} error={error} />;
  if (status === 'out')
    return <Navigate to="/login" replace state={left ? null : { from: location.pathname + location.search }} />;
  return <Shell user={user} pathname={location.pathname} online={online} />;
}

function Shell({ user, pathname, online }) {
  // Applies how this person wants the page to look, on every device they use.
  useSettings();
  // The first questions stand alone, so nothing competes with them. Skipping is always possible (ONB-01).
  const alone = pathname === '/app/onboarding';
  // A live room takes the whole screen and brings its own way out (PRD 27). The room says so itself, because the same
  // address shows a setup before the debate and a report after it.
  const [bare, setBare] = useState(false);
  // The sections of the settings are one page. Any other address is a new one, and comes in.
  const page = pathname.startsWith('/app/settings') ? '/app/settings' : pathname;
  const outlet = (
    <Suspense fallback={<Waiting />}>
      <div key={page} className={bare ? undefined : 'enter-page'}>
        <Outlet context={setBare} />
      </div>
    </Suspense>
  );
  return (
    <div className="flex grow flex-col md:flex-row">
      <Ambient />
      {!alone && !bare && <Places role={user.role} pathname={pathname} />}
      <div className={cx('flex min-w-0 grow flex-col', !bare && 'pb-24 md:pb-0')}>
        <header className={cx('page-x min-h-touch items-center justify-end gap-4 pt-3', bare ? 'hidden' : 'flex')}>
          {!alone && !bare && (
            <>
              <Bell />
              <Link
                to="/app/settings/account"
                className="motion-press inline-flex min-h-touch min-w-0 items-center gap-3 rounded-full text-14 text-muted hover:text-text"
              >
                <span className="truncate">{user.display_name}</span>
                <span className="sr-only">{app.settings.sections.account}</span>
                <UserAvatar user={user} />
              </Link>
            </>
          )}
        </header>
        {!online && !bare && (
          <p role="status" className="page-x py-2 text-14 text-warn">
            {common.offline}
          </p>
        )}
        <main id="main" tabIndex={-1} className="grow outline-none">
          {outlet}
        </main>
      </div>
    </div>
  );
}

/** A link that looks like the main action, for pages inside the app. */
export const ActionLink = ({ to, variant, children, ...rest }) => (
  <Link {...rest} to={to} data-follow="" className={buttonClass({ variant })}>
    {children}
  </Link>
);
