import { afterAll, beforeAll, expect, test } from 'vitest';
import { PASSWORD, startAccounts } from './people.js';

let app;
beforeAll(async () => {
  app = await startAccounts(19, { env: { API_ORIGIN: 'https://api.tarq.test' } });
});
afterAll(() => app.stop());

test('over https the cookie has a name that a page without https cannot set', async () => {
  const { email } = await app.person();
  const signedIn = await app.browser().post('/auth/login', { email, password: PASSWORD });
  expect(signedIn.setCookie).toMatch(/^__Secure-tarq_refresh=[^;]+;.*HttpOnly;.*Secure;.*SameSite=Strict/);
  const value = /tarq_refresh=([^;]*)/.exec(signedIn.setCookie)[1];
  const refresh = (name) => app.browser().post('/auth/refresh', {}, { headers: { cookie: `${name}=${value}` } });
  expect((await refresh('tarq_refresh')).status).toBe(401);
  expect((await refresh('__Secure-tarq_refresh')).status).toBe(200);
});
