import { readFileSync } from 'node:fs';
import { PID_FILE } from '../ports.mjs';
import { expect, open, test } from './test.js';

test('the page does not notice when the real worker is killed in the middle of a reply (JOB-03)', async ({ page }) => {
  test.setTimeout(75_000);
  await open(page, '/dev/skeleton');
  await page.getByText('Slow', { exact: true }).click();
  await page.getByRole('button', { name: 'Run the skeleton' }).click();
  const sentences = page.getByTestId('reply').locator('[data-index]');
  await expect(sentences).toHaveCount(1);
  const { worker } = JSON.parse(readFileSync(PID_FILE, 'utf8'));
  process.kill(worker, 'SIGKILL');
  // The stack starts another worker, which picks the job up once the dead one's lock has run out.
  await expect(sentences).toHaveCount(3, { timeout: 60_000 });
  await expect(page.getByTestId('connection')).toHaveAttribute('data-status', 'closed');
  expect(JSON.parse(readFileSync(PID_FILE, 'utf8')).worker).not.toBe(worker);
  expect(await sentences.evaluateAll((items) => items.map((item) => item.dataset.index))).toEqual(['0', '1', '2']);
  await expect(page.getByTestId('events').getByRole('cell', { name: 'done', exact: true })).toHaveCount(1);
});
