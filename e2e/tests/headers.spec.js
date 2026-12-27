import { get } from 'node:http';
import { API_ORIGIN, PUBLIC_PATHS, WEB_PORT } from '../ports.mjs';
import { expect, test } from './test.js';

test('pages carry the security headers, and scripts can only come from us', async ({ request }) => {
  for (const path of [...PUBLIC_PATHS, '/nothing-here']) {
    const response = await request.get(path);
    const headers = response.headers();
    const policy = headers['content-security-policy'];
    expect(policy).toContain("script-src 'self';");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain(API_ORIGIN);
    expect(headers).toMatchObject({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'strict-origin-when-cross-origin',
    });
    expect(headers['permissions-policy']).toContain('microphone=(self)');
    expect(headers['strict-transport-security']).toContain('max-age=');
    expect(await response.text()).not.toMatch(/<script(?![^>]*\bsrc=)/);
  }
});

test('an unknown address answers 404 and still helps', async ({ request }) => {
  const response = await request.get('/nothing-here');
  expect(response.status()).toBe(404);
  expect(await response.text()).toContain('There is nothing at this address');
});

/** Sent as written. Browsers and Playwright tidy such paths up before sending them. */
const raw = (path) =>
  new Promise((resolve, reject) =>
    get({ host: 'localhost', port: WEB_PORT, path }, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve({ status: response.statusCode, location: response.headers.location, body }));
    }).on('error', reject),
  );

test('paths cannot leave the site folder or lead to another site', async () => {
  for (const path of [
    '/..%2f..%2fpackage.json',
    '/%2e%2e/%2e%2e/.env',
    '/assets/../../package.json',
    '/..\\..\\.env',
    '/%',
    '/%00',
  ]) {
    const response = await raw(path);
    expect(response.status, path).toBe(404);
    expect(response.body, path).toContain('There is nothing at this address');
  }
  for (const path of ['//example.com/', '/\\example.com/', '/%2fexample.com/', '/\\/example.com//']) {
    const { status, location } = await raw(path);
    expect([status, location], path).toEqual([404, undefined]);
  }
  expect(await raw('/about/?a=1')).toMatchObject({ status: 308, location: '/about?a=1' });
});

test('hashed files are kept by the browser, pages are not', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const script = /src="(\/assets\/[^"]+\.js)"/.exec(html)[1];
  const file = await request.get(script);
  expect(file.headers()['cache-control']).toContain('immutable');
  expect(file.headers()['content-encoding']).toBe('br');
  const page = await request.get('/');
  expect(page.headers()['cache-control']).toBe('no-cache');
  expect((await request.get('/', { headers: { 'if-none-match': page.headers().etag } })).status()).toBe(304);
});
