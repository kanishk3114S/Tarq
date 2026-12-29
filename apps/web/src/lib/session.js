import { ApiError } from './api.js';
import { hadSession, rememberSession } from './session-hint.js';

const LOCK = 'tarq-refresh';
const EARLY_MS = 30_000;
const NEEDS_SIGN_IN = new Set(['UNAUTHENTICATED', 'SESSION_EXPIRED']);

/** Sound that was not sent yet belongs to whoever is leaving. The name is the one in local-audio.js. */
const forgetRecordings = () => void globalThis.indexedDB?.deleteDatabase('tarq-audio');

/** One tab at a time, so every tab uses the newest cookie (AUTH-12). Without locks the server's grace time covers it. */
const alone = (work) => (navigator.locks ? navigator.locks.request(LOCK, work) : work());

/**
 * Who is signed in. The access token stays inside this closure: never in storage, never in the page (PRD 18.4).
 * `expired` means somebody was signed in here and has to sign in again to go on (AUTH-14).
 * `left` means they went on purpose, so signing in next starts at home.
 * @typedef {{status: 'starting' | 'in' | 'out' | 'expired' | 'unreachable', user: any, error?: Error, deletedOn?: string, left?: boolean}} SessionState
 * @param {{api: ReturnType<typeof import('./api.js').createApi>, channel?: BroadcastChannel | null, now?: () => number}} options
 */
export function createSession({ api, channel = null, now = Date.now }) {
  /** @type {SessionState} */
  let state = { status: 'starting', user: null };
  let token = null;
  let expiresAt = 0;
  let refreshing = null;
  const listeners = new Set();
  const set = (next) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  const auth = (path, body = {}) => api.request(`/auth${path}`, { method: 'POST', body, cookies: true, token });

  function accept({ access_token: accessToken, expires_in_seconds: seconds, user }) {
    token = accessToken;
    expiresAt = now() + seconds * 1000;
    rememberSession(true);
    set({ status: 'in', user });
  }
  function clear(status = 'out', notice = {}) {
    token = null;
    expiresAt = 0;
    if (status === 'out') rememberSession(false);
    set({ status, user: status === 'expired' ? state.user : null, ...notice });
  }

  /** Requests that need a new token at the same moment share one refresh. */
  function refresh() {
    refreshing ??= alone(() => auth('/refresh'))
      .then(({ data }) => accept(data))
      .catch((error) => {
        if (NEEDS_SIGN_IN.has(error.code) || error.code === 'ACCOUNT_SUSPENDED') clear(state.user ? 'expired' : 'out');
        throw error;
      })
      .finally(() => {
        refreshing = null;
      });
    return refreshing;
  }

  channel?.addEventListener('message', ({ data }) => {
    if (data === 'out') clear();
    // Somebody signed in, out or as someone else in another tab: ask who this browser is now.
    if (data === 'in' && state.status !== 'in') refresh().catch(() => {});
  });

  return {
    getState: () => state,
    /** @param {() => void} listener */
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Find out, once per page load, whether this browser is signed in. */
    async start() {
      if (state.status === 'in') return;
      if (!hadSession()) {
        clear();
        return;
      }
      set({ status: 'starting', user: null });
      try {
        await refresh();
      } catch (error) {
        if (state.status === 'starting') set({ status: 'unreachable', user: null, error });
      }
    },
    /** Sign in or finish registering. @param {'/login' | '/otp/verify' | '/verify-email'} path @param {object} body */
    async signIn(path, body) {
      const { data } = await alone(() => auth(path, body));
      accept(data);
      channel?.postMessage('in');
      return data.user;
    },
    /** Ask for a code or reset a password: no session comes out of it. @param {string} path @param {object} body */
    ask: async (path, body) => (await auth(path, body)).data,
    /** For what works without an account, such as a link in an email. @param {string} path @param {object} body */
    anonymous: async (path, body) => (await api.request(path, { method: 'POST', body })).data,
    /** @param {{everywhere?: boolean}} [options] */
    async signOut({ everywhere = false } = {}) {
      if (everywhere) await this.request('/auth/logout-all', { method: 'POST', body: {}, cookies: true });
      else await alone(() => auth('/logout'));
      clear('out', { left: true });
      forgetRecordings();
      channel?.postMessage('out');
    },
    /**
     * The server has already ended the session, for example after a deletion.
     * @param {{deletedOn?: string, left?: boolean}} [notice] What the sign-in page should say about it.
     */
    forget(notice) {
      clear('out', { ...notice, left: true });
      forgetRecordings();
      channel?.postMessage('out');
    },
    /** @param {any} user */
    setUser: (user) => set({ ...state, user }),
    /**
     * A request as this person. Renews the token before it runs out, and once more if the server disagrees.
     * @param {string} path @param {any} [options]
     */
    async request(path, options = {}) {
      if (expiresAt - now() < EARLY_MS) await refresh();
      const used = token;
      try {
        return await api.request(path, { ...options, token });
      } catch (error) {
        if (!(error instanceof ApiError) || !NEEDS_SIGN_IN.has(error.code)) throw error;
        if (token === used) await refresh();
        return api.request(path, { ...options, token });
      }
    },
    /** The same for an answer that stays open, such as the live events of a room. @param {string} url @param {RequestInit} init */
    async open(url, init) {
      const send = () => fetch(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` } });
      if (expiresAt - now() < EARLY_MS) await refresh();
      const used = token;
      const response = await send();
      if (response.status !== 401) return response;
      await response.body?.cancel();
      if (token === used) await refresh();
      return send();
    },
  };
}
