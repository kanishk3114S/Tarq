import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ApiError } from '../src/lib/api.js';
import { createSession } from '../src/lib/session.js';
import { hadSession, rememberSession } from '../src/lib/session-hint.js';

const user = { id: 'u1', display_name: 'Asha' };
const failure = (code, status = 401) => new ApiError({ code, message: 'no', requestId: 'req_x', status });
let clock;
let tokens;
/** A server that hands out a new token with every refresh. `answers` changes what a path does. */
const setup = (answers = {}, channel = null) => {
  const request = vi.fn(async (path, options) => {
    if (answers[path]) return answers[path](options);
    if (path === '/auth/refresh' || path === '/auth/login')
      return { data: { access_token: `t${(tokens += 1)}`, expires_in_seconds: 900, user } };
    return { data: { path, token: options.token } };
  });
  return { request, session: createSession({ api: { request }, channel, now: () => clock }) };
};
const calls = (request, path) => request.mock.calls.filter(([called]) => called === path).length;

beforeEach(() => {
  clock = 1_000_000;
  tokens = 0;
  rememberSession(true);
});
afterEach(() => vi.unstubAllGlobals());

describe('who is signed in', () => {
  test('a browser that never signed in here asks the server nothing', async () => {
    rememberSession(false);
    const { session, request } = setup();
    await session.start();
    expect(session.getState().status).toBe('out');
    expect(request).not.toHaveBeenCalled();
  });
  test('a known browser finds out with one refresh, and the token is nowhere to be read', async () => {
    const { session } = setup();
    await session.start();
    expect(session.getState()).toEqual({ status: 'in', user });
    expect(JSON.stringify([session.getState(), { ...localStorage }, { ...sessionStorage }])).not.toContain('t1');
  });
  test('no connection is not the same as signed out', async () => {
    let online = false;
    const { session } = setup({
      '/auth/refresh': async () => {
        if (!online) throw new ApiError({ code: 'NETWORK', message: 'no', requestId: 'req_x', retryable: true });
        return { data: { access_token: 't', expires_in_seconds: 900, user } };
      },
    });
    await session.start();
    expect(session.getState()).toMatchObject({ status: 'unreachable', error: { code: 'NETWORK' } });
    expect(hadSession()).toBe(true);
    online = true;
    await session.start();
    expect(session.getState().status).toBe('in');
  });
  test('a session that is over before the page opened means signed out, not expired', async () => {
    const { session } = setup({ '/auth/refresh': async () => Promise.reject(failure('SESSION_EXPIRED')) });
    await session.start();
    expect(session.getState().status).toBe('out');
    expect(hadSession()).toBe(false);
  });
});

describe('requests', () => {
  test('requests that need a new token at the same moment share one refresh (AUTH-12)', async () => {
    const { session, request } = setup();
    await session.start();
    clock += 890_000;
    const answers = await Promise.all(['/a', '/b', '/c'].map((path) => session.request(path)));
    expect(calls(request, '/auth/refresh')).toBe(2);
    expect(answers.map(({ data }) => data.token)).toEqual(['t2', 't2', 't2']);
  });
  test('tabs take turns: the refresh runs inside a lock the whole browser shares', async () => {
    const locks = { request: vi.fn((_name, work) => work()) };
    vi.stubGlobal('navigator', { ...navigator, locks });
    const { session } = setup();
    await session.start();
    expect(locks.request).toHaveBeenCalledWith('tarq-refresh', expect.any(Function));
  });
  test('when the server disagrees with the clock, one refresh and one more try', async () => {
    let first = true;
    const { session, request } = setup({
      '/a': async ({ token }) => {
        if (!first) return { data: token };
        first = false;
        throw failure('SESSION_EXPIRED');
      },
    });
    await session.start();
    expect((await session.request('/a')).data).toBe('t2');
    expect(calls(request, '/a')).toBe(2);
  });
  test('a session ended elsewhere keeps the page and asks for a sign-in (AUTH-14)', async () => {
    let over = false;
    const { session } = setup({
      '/auth/refresh': async () => {
        if (over) throw failure('SESSION_EXPIRED');
        return { data: { access_token: 't', expires_in_seconds: 900, user } };
      },
      '/a': async () => Promise.reject(failure('SESSION_EXPIRED')),
    });
    await session.start();
    over = true;
    await expect(session.request('/a')).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(session.getState()).toMatchObject({ status: 'expired', user });
  });
  test('any other problem is passed on without a second try', async () => {
    const { session, request } = setup({ '/a': async () => Promise.reject(failure('NOT_FOUND', 404)) });
    await session.start();
    await expect(session.request('/a')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(calls(request, '/a')).toBe(1);
  });
});

describe('other tabs', () => {
  test('hear about signing out, and signing in', async () => {
    const channel = Object.assign(new EventTarget(), { postMessage: vi.fn() });
    const { session } = setup({}, channel);
    await session.start();
    channel.dispatchEvent(new MessageEvent('message', { data: 'out' }));
    expect(session.getState()).toMatchObject({ status: 'out', user: null });
    channel.dispatchEvent(new MessageEvent('message', { data: 'in' }));
    await vi.waitFor(() => expect(session.getState().status).toBe('in'));
    await session.signOut();
    expect(channel.postMessage).toHaveBeenCalledWith('out');
    expect(session.getState()).toMatchObject({ status: 'out', left: true });
  });
});
