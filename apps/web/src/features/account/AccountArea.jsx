import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Outlet } from 'react-router';
import { SessionContext, makeSession } from '../../app/session-context.js';
import { ToastProvider } from '../../components/ui/Toast.jsx';
import messages from '../../messages/app.en.json';
import { ConfirmIdentity } from './ConfirmIdentity.jsx';

const { common } = messages;

// A changed value shows before the next frame, so a switch never jumps back for a moment.
notifyManager.setScheduler(queueMicrotask);

const makeQueries = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (count, error) => /** @type {any} */ (error).retryable === true && count < 1,
        retryDelay: 600,
        // Without a connection a request fails at once and the screen says so, instead of loading for ever.
        networkMode: 'always',
      },
      mutations: { networkMode: 'always' },
    },
  });

/** Everything around signing in and the app itself. Public pages never load this. */
export default function AccountArea() {
  const [session] = useState(makeSession);
  const [queries] = useState(makeQueries);
  useEffect(() => {
    void session.start();
    // What one person loaded must never be shown to the next one who signs in on this page.
    let known = session.getState().user?.id;
    return session.subscribe(() => {
      const id = session.getState().user?.id;
      if (known && id !== known) queries.clear();
      known = id;
    });
  }, [session, queries]);
  return (
    <SessionContext value={session}>
      <QueryClientProvider client={queries}>
        <ToastProvider regionLabel={common.notifications} closeLabel={common.close}>
          <ConfirmIdentity>
            <Outlet />
          </ConfirmIdentity>
        </ToastProvider>
      </QueryClientProvider>
    </SessionContext>
  );
}
