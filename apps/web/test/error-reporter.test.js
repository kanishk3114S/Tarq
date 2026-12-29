import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { readWebConfig } from '../src/lib/config.js';
import { pageOf, reportOf, startErrorReporter } from '../src/lib/error-reporter.js';

const SAID = 'my son is called Rohan and asha@example.com is my address';
const about = {
  release: 'abc123',
  appEnv: 'production',
  path: '/app/debate/dbt_1f/report',
  origin: 'https://tarq.example',
};
const DSN = 'https://publickey@errors.example/42';
let stop = () => {};
beforeEach(() => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response())));
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
});
const broken = (message = SAID) => {
  const error = new TypeError(message);
  error.stack = `TypeError: ${message}\n    at Answer (https://tarq.example/assets/Room-x1.js:3:141)\n    at other (https://elsewhere.example/a.js:1:2)`;
  return error;
};

test('a report says where the code broke and never what was said (OBS-04)', () => {
  const report = reportOf(Object.assign(broken(), { code: 'LLM_FAILED', details: SAID }), about);
  expect(report).toMatchObject({
    release: 'abc123',
    environment: 'production',
    transaction: '/app/debate/:id/report',
    tags: { code: 'LLM_FAILED' },
  });
  expect(report.exception.values[0]).toEqual({
    type: 'TypeError',
    stacktrace: {
      frames: [{ function: 'Answer', filename: '/assets/Room-x1.js', lineno: 3, colno: 141, in_app: true }],
    },
  });
  expect(JSON.stringify(report)).not.toMatch(/Rohan|asha|dbt_|elsewhere/);
});

test('names, codes and thrown words that carry text are left out', () => {
  for (const thrown of [SAID, { name: SAID, code: SAID }, null, undefined, 7])
    expect(JSON.stringify(reportOf(thrown, about))).not.toMatch(/Rohan|asha/);
});

test('ids leave the address', () => {
  expect(pageOf('/admin/users/6b3397e5c046fc69a44c4b4c')).toBe('/admin/users/:id');
  expect(pageOf('/app/settings/privacy')).toBe('/app/settings/privacy');
});

test('it sends each problem once, without cookies, and stops at ten', () => {
  stop = startErrorReporter({ errorTrackerDsn: DSN, release: 'a', appEnv: 'production' });
  const crash = (error) => window.dispatchEvent(new CustomEvent('tarq:crash', { detail: error }));
  crash(broken());
  crash(broken('something else'));
  expect(fetch).toHaveBeenCalledTimes(1);
  const [address, options] = fetch.mock.calls[0];
  expect(address).toBe('https://errors.example/api/42/envelope/?sentry_key=publickey&sentry_version=7');
  expect(options).toMatchObject({ method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer' });
  expect(options.body).not.toMatch(/Rohan/);
  for (let index = 0; index < 20; index += 1)
    crash(Object.assign(new Error('x'), { name: `Kind${'abcdefghijklmnopqrst'[index]}` }));
  expect(fetch).toHaveBeenCalledTimes(10);
});

test('without an address nothing listens, and a wrong address stops the build', () => {
  stop = startErrorReporter({ errorTrackerDsn: null, release: 'a', appEnv: 'local' });
  window.dispatchEvent(new CustomEvent('tarq:crash', { detail: broken() }));
  expect(fetch).not.toHaveBeenCalled();
  const env = { VITE_API_BASE_URL: 'https://api.example/api/v1', VITE_APP_ENV: 'production' };
  expect(readWebConfig(env).errorTrackerDsn).toBeNull();
  expect(readWebConfig({ ...env, VITE_ERROR_TRACKER_DSN: DSN }).errorTrackerDsn).toBe(DSN);
  expect(() => readWebConfig({ ...env, VITE_ERROR_TRACKER_DSN: 'errors.example' })).toThrow(/VITE_ERROR_TRACKER_DSN/);
});
