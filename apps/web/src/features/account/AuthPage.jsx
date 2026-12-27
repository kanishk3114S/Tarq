import { Navigate, useLocation } from 'react-router';
import { useSession } from '../../app/session-context.js';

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
    <div className="page-x grid gap-x-16 gap-y-8 py-12 md:grid-cols-2 md:py-24">
      <div className="max-w-narrow">
        <h1 className="display text-hero">{title}</h1>
        <p className="mt-4 text-18 text-muted">{text}</p>
        {aside}
      </div>
      <div className="panel rim w-full max-w-narrow p-5 sm:p-8 md:justify-self-end">{children}</div>
    </div>
  );
}
