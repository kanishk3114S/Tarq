import { expect, test as base } from '@playwright/test';
import { API_ORIGIN, CONTROL_PORT, STORAGE_ORIGIN, WEB_ORIGIN } from '../ports.mjs';

/** Every browser test also fails on a console error, an uncaught error, or a request to anyone but us. */
export const test = base.extend({
  allowedErrors: [[], { option: true }],
  page: async ({ page, allowedErrors }, use) => {
    await fetch(`http://127.0.0.1:${CONTROL_PORT}/forget-address`, { method: 'POST' });
    // Some computers have voices and the one in CI has none. Without them a test sees the same everywhere, and nobody hears it.
    await page.addInitScript(() => {
      if (window.speechSynthesis) window.speechSynthesis.getVoices = () => [];
    });
    const problems = [];
    page.on('console', (message) => {
      if (message.type() === 'error' && !allowedErrors.some((pattern) => pattern.test(message.text())))
        problems.push(`console: ${message.text()}`);
    });
    page.on('pageerror', (error) => problems.push(`error: ${error.message}`));
    page.on('request', (request) => {
      const { origin, protocol } = new URL(request.url());
      if (protocol.startsWith('http') && ![WEB_ORIGIN, API_ORIGIN, STORAGE_ORIGIN].includes(origin))
        problems.push(`third party: ${origin}`);
    });
    await use(page);
    expect(problems).toEqual([]);
  },
});
export { expect };

/** Waits until the page answers to clicks, not only until its HTML is there. */
export const open = async (page, path) => {
  const response = await page.goto(path);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  return response;
};
