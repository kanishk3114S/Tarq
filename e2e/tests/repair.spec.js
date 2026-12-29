import { act, practise, signUp } from './people.js';
import { expect, open, test } from './test.js';

test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
const BETTER =
  'A later start helps because teenagers sleep longer. For example, my school tried it and marks went up, which shows that it works.';

/** The report of a written SOLO, on screen. */
async function report(page) {
  const person = await signUp(page);
  const debate = await practise(page, person);
  await open(page, `/app/debate/${debate.id}/report`);
  return { person, debate };
}

test('one weak argument again, in writing: the suggestion waits, the score stays (REPAIR-01 to REPAIR-04)', async ({
  page,
}) => {
  await report(page);
  const score = await page.getByRole('img', { name: /out of 96/ }).getAttribute('aria-label');
  await expect(page.getByText('AI suggestion', { exact: true }).first()).toBeHidden();
  await page.getByRole('link', { name: 'Repair an argument' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Make this argument again' })).toBeVisible();
  await expect(page.getByText('3 tries left for this argument. 5 left today.')).toBeVisible();
  await expect(page.getByText('AI suggestion', { exact: true })).toHaveCount(0);

  const box = page.getByLabel('Your argument, again');
  await box.fill(BETTER);
  await page.waitForTimeout(400);
  await page.reload();
  await expect(box).toHaveValue(BETTER);
  await page.getByRole('button', { name: 'Check it' }).click();
  const landed = page.getByRole('heading', { name: 'That repair landed' });
  await expect(landed).toBeVisible({ timeout: 20_000 });
  await expect(landed).toBeFocused();
  await expect(page.getByText('AI suggestion', { exact: true })).toBeVisible();
  await expect(page.getByText('2 tries left for this argument. 4 left today.')).toBeVisible();

  await page.getByRole('button', { name: 'Try once more' }).click();
  await expect(box).toHaveValue('');
  await page.getByRole('link', { name: 'Back to the report' }).click();
  await expect(page.getByRole('img', { name: /out of 96/ })).toHaveAttribute('aria-label', score);
});

test('spoken: record, listen, send, and see what changed', async ({ page }) => {
  await report(page);
  await page.getByRole('link', { name: 'Repair an argument' }).click();
  await page.getByRole('button', { name: 'Speak instead' }).click();
  await page.getByRole('button', { name: 'Tap to speak' }).click();
  const stop = page.getByRole('button', { name: 'Tap to finish' });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(2500);
  await stop.click();
  await page.getByRole('button', { name: 'Use this take' }).click();
  await expect(page.getByRole('heading', { name: 'What changed' })).toBeVisible({ timeout: 30_000 });
});

test('a failure to send keeps the words, and a wrong address says so', async ({ page }) => {
  const { debate } = await report(page);
  await page.getByRole('link', { name: 'Make it again' }).first().click();
  await page.route(/\/repairs$/, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
  await page.getByLabel('Your argument, again').fill(BETTER);
  await page.getByRole('button', { name: 'Check it' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Your argument, again')).toHaveValue(BETTER);
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await open(page, `/app/debate/${debate.id}/repair/nothing`);
  await expect(page.getByRole('heading', { name: 'There is nothing to repair here' })).toBeVisible();
});

test('the other side: a debate of its own, and how fairly the earlier arguments were treated (PRD 23.3)', async ({
  page,
}) => {
  const { person } = await report(page);
  await page.getByRole('button', { name: 'Argue the other side' }).click();
  await expect(page).toHaveURL(/\/app\/debate\/dbt_[0-9a-f]{32}$/);
  const id = page.url().split('/').at(-1);
  await page.getByRole('link', { name: 'Change setup' }).click();
  await expect(page.getByText(/You argued the other side of this before/)).toBeVisible();
  await act(page, person, `/debates/${id}/start`, { version: 1 });
  const content = `${BETTER} `.repeat(3).trim();
  await act(page, person, `/debates/${id}/turns`, { input_type: 'text', content });
  await act(page, person, `/debates/${id}/evaluation`, { transcript_checked: true });
  await open(page, `/app/debate/${id}`);
  await expect(page).toHaveURL(/\/report$/, { timeout: 25_000 });
  await expect(page.getByRole('heading', { name: 'How fairly did you represent the other side?' })).toBeVisible();
  await expect(page.getByText(/^(Treated fairly|Treated in part|Left out)$/).first()).toBeVisible({ timeout: 20_000 });
});

test('a second attempt starts with the one thing to work on (PRD 23.1)', async ({ page }) => {
  await report(page);
  const thing = await page.getByRole('heading', { name: 'Work on this next' }).locator('xpath=following-sibling::p[1]');
  const name = await thing.textContent();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByRole('link', { name: 'Change setup' }).click();
  await expect(page.getByRole('region', { name: 'From last time' })).toContainText(name);
});
