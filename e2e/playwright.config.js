import { defineConfig, devices } from '@playwright/test';
import { WEB_ORIGIN } from './ports.mjs';

// A pretend microphone that beeps. The browser says yes to it by itself, as a person would.
const launchOptions = { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] };
const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, launchOptions };
const phone = { ...devices['Pixel 7'], viewport: { width: 360, height: 640 }, launchOptions };

const safari = process.env.E2E_WEBKIT !== '0';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 7000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  // With 4, a laptop with 16 GB stood still for seconds and pages failed that were fine.
  workers: 2,
  // `github` writes each failure on the page of the run, where no sign-in is needed.
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: WEB_ORIGIN, actionTimeout: 15_000, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    // Only pictures for the phase reports: `SHOTS=folder npx playwright test --project=shots`.
    ...(process.env.SHOTS ? [{ name: 'shots', use: desktop, testMatch: /shots/ }] : []),
    // One timing, alone: `LATENCY=1 npx playwright test --project=latency`.
    ...(process.env.LATENCY ? [{ name: 'latency', use: desktop, testMatch: /latency/ }] : []),
    { name: 'desktop', use: desktop, testIgnore: /resilience|shots|latency|signed-in/ },
    { name: 'phone', use: phone, testIgnore: /headers|resilience|shots|latency|signed-in/ },
    // Safari's engine. Set E2E_WEBKIT=0 where it is not installed.
    ...(!safari ? [] : [{ name: 'safari', use: { ...devices['iPhone 14'] }, testMatch: /landing|skeleton|signed-in/ }]),
    // Kills the one worker everybody shares, so it runs alone after everything else.
    {
      name: 'resilience',
      use: desktop,
      testMatch: /(^|[\\/])resilience\.spec\.js$/,
      dependencies: ['desktop', 'phone', ...(safari ? ['safari'] : [])],
    },
    // Flips global switches and the spend cap for everybody, so it runs alone after the worker-kill test.
    {
      name: 'outage',
      use: desktop,
      testMatch: /(^|[\\/])outage-resilience\.spec\.js$/,
      dependencies: ['resilience'],
    },
  ],
  webServer: {
    command: 'node stack.mjs',
    url: `${WEB_ORIGIN}/healthz`,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});
