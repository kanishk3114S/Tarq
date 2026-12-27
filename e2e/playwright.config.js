import { defineConfig, devices } from '@playwright/test';
import { WEB_ORIGIN } from './ports.mjs';

const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };
const phone = { ...devices['Pixel 7'], viewport: { width: 360, height: 640 } };

const safari = process.env.E2E_WEBKIT !== '0';

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 7000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: WEB_ORIGIN, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    // Only pictures for the phase reports: `SHOTS=folder npx playwright test --project=shots`.
    ...(process.env.SHOTS ? [{ name: 'shots', use: desktop, testMatch: /shots/ }] : []),
    { name: 'desktop', use: desktop, testIgnore: /resilience|shots/ },
    { name: 'phone', use: phone, testIgnore: /headers|resilience|shots/ },
    // Safari's engine. Set E2E_WEBKIT=0 where it is not installed.
    ...(!safari ? [] : [{ name: 'safari', use: { ...devices['iPhone 14'] }, testMatch: /landing|skeleton/ }]),
    // Kills the one worker everybody shares, so it runs alone, last.
    {
      name: 'resilience',
      use: desktop,
      testMatch: /resilience/,
      dependencies: ['desktop', 'phone', ...(safari ? ['safari'] : [])],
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
