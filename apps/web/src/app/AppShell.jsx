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
import { cx } from '../lib/cx.js';
import { errorText } from '../lib/errors.js';
import app from '../messages/app.en.json';
import messages from '../messages/en.json';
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
/** Only editors see this one. The server decides what they may do there. */
const TOPICS = { to: '/admin/topics', label: nav.admin, Icon: TopicsIcon };
const EDITORS = ['content_editor', 'admin'];

const subscribe = (notify) => {
  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);
  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
  };
};
const useOnline = () => useSyncExternalStore(subscribe, () => navigator.onLine);

const PLACE =
  'motion-press group flex min-h-touch items-center gap-3 rounded-control text-muted hover:text-text aria-[current=page]:text-text';

/** The way around: a rail beside the page, or a bar at the bottom where a thumb reaches it (PRD 29). */
function Places({ role }) {
  const places = EDITORS.includes(role) ? [...PLACES, TOPICS] : PLACES;
  return (
    <nav
      aria-label={nav.main}
      className="max-md:glass max-md:rim max-md:fixed! inset-x-0 bottom-0 z-dock flex justify-around px-2 md:border-r md:border-hairline md:bg-surface md:sticky md:inset-x-auto md:top-0 md:h-dvh md:w-figure-md md:shrink-0 md:flex-col md:justify-start md:gap-1 md:px-4 md:py-6"
    >
      <Link
        to="/app"
        aria-label={messages.common.home}
        className="display mb-6 hidden min-h-touch items-center gap-2 px-3 text-20 md:inline-flex"
      >
        <TarqMark className="size-5" />
        {messages.common.brand}
      </Link>
      {places.map(({ to, label, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          className={cx(
            PLACE,
            'min-w-0 grow basis-0 flex-col justify-center gap-0 py-2 text-12 md:grow-0 md:basis-auto md:flex-row md:justify-start md:gap-3 md:px-3 md:text-16 md:aria-[current=page]:bg-raised',
          )}
        >
          <Icon className="size-5 shrink-0" />
          {label}
        </NavLink>
      ))}
    </nav>
  );
}

const Waiting = () => (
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
  return (
    <div className="flex grow flex-col md:flex-row">
      {!alone && <Places role={user.role} />}
      <div className="flex min-w-0 grow flex-col pb-24 md:pb-0">
        <header className="page-x flex min-h-touch items-center justify-end gap-4 pt-3">
          {!alone && (
            <Link
              to="/app/settings/account"
              className="motion-press inline-flex min-h-touch items-center gap-3 rounded-full pl-3 text-14 text-muted hover:text-text"
            >
              <span className="truncate">{user.display_name}</span>
              <span className="sr-only">{app.settings.sections.account}</span>
              <UserAvatar user={user} />
            </Link>
          )}
        </header>
        {!online && (
          <p role="status" className="page-x py-2 text-14 text-warn">
            {common.offline}
          </p>
        )}
        <main id="main" tabIndex={-1} className="grow outline-none">
          <Suspense fallback={<Waiting />}>
            <Outlet />
          </Suspense>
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
