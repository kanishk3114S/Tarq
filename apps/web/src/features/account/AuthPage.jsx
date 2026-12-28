import { Navigate, useLocation } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { Ambient } from '../../components/ui/InteractiveSurface.jsx';
import { Exchange } from './Exchange.jsx';

/** Somebody new answers a few questions first, once. */
export const homeOf = (user, from) =>
  user.onboarding.status === 'pending' || user.onboarding.status === 'in_progress'
    ? '/app/onboarding'
    : (from ?? '/app');

/**
 * The frame of every page for people who are signed out: what it is about on one side, the form on the other.
 * Somebody who is signed in goes on to the app.
 */
export function AuthPage({ title, text, children, aside }) {
  const { status, user } = useSession();
  const { state } = useLocation();
  if (status === 'in') return <Navigate to={homeOf(user, state?.from)} replace />;
  return (
    <div className="enter-page page-x grid gap-x-16 gap-y-8 py-12 md:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] md:py-16">
      <Ambient />
      <div className="min-w-0">
        <div className="max-w-narrow">
          <h1 className="display text-hero">{title}</h1>
          <p className="mt-4 text-18 text-muted">{text}</p>
          {aside}
        </div>
        <Exchange />
      </div>
      <div
        data-follow=""
        className="glass rim sheen w-full max-w-narrow self-start rounded-panel p-5 shadow-float sm:p-8"
      >
        {children}
      </div>
    </div>
  );
}
