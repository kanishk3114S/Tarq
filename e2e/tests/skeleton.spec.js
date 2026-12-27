import { API_ORIGIN } from '../ports.mjs';
import { expect, open, test } from './test.js';

const sentences = (page) => page.getByTestId('reply').locator('[data-index]');

test('one click goes through every service and back', async ({ page }) => {
  await open(page, '/dev/skeleton');
  await page.getByRole('button', { name: 'Run the skeleton' }).click();
  await expect(page.getByTestId('connection')).toHaveAttribute('data-status', 'closed');
  await expect(sentences(page)).toHaveCount(3);
  await expect(page.getByTestId('job-id')).toHaveText(/^skj_[0-9a-f]{32}$/);
  await expect(page.getByTestId('request-id')).toHaveText(/^req_/);
  await expect(page.getByTestId('events').getByRole('cell', { name: 'done', exact: true })).toHaveCount(1);
});

test('a cut connection comes back without gaps or repeats', async ({ page }) => {
  await open(page, '/dev/skeleton');
  await page.getByText('Slow', { exact: true }).click();
  await page.getByRole('button', { name: 'Run the skeleton' }).click();
  await expect(sentences(page)).toHaveCount(1);
  await page.getByRole('button', { name: 'Cut the connection' }).click();
  await expect(page.getByTestId('connection')).toHaveAttribute('data-status', 'reconnecting');
  await expect(page.getByTestId('connection')).toHaveAttribute('data-status', 'closed', { timeout: 20_000 });
  expect(await sentences(page).evaluateAll((items) => items.map((item) => item.dataset.index))).toEqual([
    '0',
    '1',
    '2',
  ]);
  const ids = await page.getByTestId('events').locator('tbody td:first-child').allInnerTexts();
  expect(new Set(ids).size).toBe(ids.length);
});

test.describe('when the api is down', () => {
  test.use({
    allowedErrors: [[/ERR_|Failed to load|Load failed|access control|Could not connect/i], { option: true }],
  });
  test('the page says so and the retry works', async ({ page }) => {
    await open(page, '/dev/skeleton');
    await page.route(`${API_ORIGIN}/**`, (route) => route.abort());
    await page.getByRole('button', { name: 'Run the skeleton' }).click();
    await expect(page.getByRole('heading', { name: "We couldn't start the run" })).toBeVisible();
    await page.unroute(`${API_ORIGIN}/**`);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(sentences(page)).toHaveCount(3);
  });
});
