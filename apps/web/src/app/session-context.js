import { createContext, use, useSyncExternalStore } from 'react';
import { createApi } from '../lib/api.js';
import { readWebConfig } from '../lib/config.js';
import { createSession } from '../lib/session.js';

/** The one session of this tab, for everything behind the sign-in. */
export const makeSession = () =>
  createSession({
    api: createApi({ baseUrl: readWebConfig(import.meta.env).apiBaseUrl }),
    channel: typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('tarq-session'),
  });

export const SessionContext = createContext(/** @type {ReturnType<typeof createSession> | null} */ (null));

/** The session with its current state. Renders again when somebody signs in or out. */
export function useSession() {
  const session = /** @type {ReturnType<typeof createSession>} */ (use(SessionContext));
  const state = useSyncExternalStore(session.subscribe, session.getState, session.getState);
  return { ...state, session };
}
