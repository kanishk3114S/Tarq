import { randomUUID } from 'node:crypto';
import { API_ORIGIN } from '../ports.mjs';
import { act, failJob, makeEditor, practise, signUp, signUpAdmin } from './people.js';
import { expect, open, test } from './test.js';

test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });

const REASON = 'Checked with the team';
/** Somebody else, in a browser of their own. */
const elsewhere = async (browser) => {
  const page = await (await browser.newContext()).newPage();
  return { page, person: await signUp(page) };
};
const confirm = async (page, label, action) => {
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(label).fill(REASON);
  await dialog.getByRole('button', { name: action, exact: true }).click();
};
const area = (page, name) =>
  page.getByRole('navigation', { name: 'Admin areas' }).getByRole('link', { name, exact: true }).click();

test('an editor finds topics and the plan, and nothing about people (PRD 26)', async ({ page }) => {
  const person = await signUp(page);
  await makeEditor(person);
  await open(page, '/admin/users');
  await expect(page).toHaveURL('/app');
  await open(page, '/admin/daily');
  await expect(page.getByRole('heading', { name: 'Confirm it is you' })).toBeVisible();
});

test('a day of the plan: warned about, filled, and left to TARQ again', async ({ page }, { project }) => {
  await signUpAdmin(page);
  await open(page, '/admin/daily');
  await expect(page.getByText(/of the next \d+ days have nothing planned/)).toBeVisible();
  // Each size has its own day, because both change the same plan.
  const day = page.locator('main ol > li').nth(project.name === 'phone' ? 3 : 5);
  await day.getByRole('button', { name: /Choose a topic/ }).click();
  const picker = page.getByRole('dialog');
  await picker.getByRole('button', { name: /^Use/ }).first().click();
  await expect(picker).toHaveCount(0);
  await expect(day.getByText('Nothing planned')).toHaveCount(0);
  await day.getByRole('button', { name: /Leave it to TARQ/ }).click();
  await expect(day.getByText('Nothing planned')).toBeVisible();
});

test('a person: found by address, suspended with a reason, and let back in', async ({ page, browser }) => {
  const other = await elsewhere(browser);
  await signUpAdmin(page);
  await open(page, '/admin/users');
  await page.getByLabel('Email, id or username').fill('example.test');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('heading', { name: 'Nobody found' })).toBeVisible();
  await page.getByLabel('Email, id or username').fill(other.person.email);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.locator('a[href^="/admin/users/"]').click();
  await expect(page).toHaveURL(/\/admin\/users\/[0-9a-f]{24}$/);
  await expect(page.getByText(other.person.email)).toBeVisible();

  await page.getByRole('button', { name: 'Suspend' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Suspend' }).click();
  await expect(page.getByText('Say it in at least 5 characters.')).toBeVisible();
  await confirm(page, 'Reason', 'Suspend');
  await expect(page.getByText('Suspended', { exact: true })).toBeVisible();
  const refused = await other.page.request.get(`${API_ORIGIN}/api/v1/users/me`, {
    headers: { authorization: `Bearer ${other.person.token}` },
  });
  expect(refused.status()).toBe(403);
  await page.getByRole('button', { name: 'Lift suspension' }).click();
  await confirm(page, 'Reason', 'Lift suspension');
  await expect(page.getByText('Active', { exact: true })).toBeVisible();
  await other.page.context().close();
});

test('an unfair report: read only where it was shared (REP-04)', async ({ page, browser }) => {
  test.slow();
  const other = await elsewhere(browser);
  const [shared, own] = [`Shared ${randomUUID()}`, `Not shared ${randomUUID()}`];
  for (const [reason, share] of [
    [own, false],
    [shared, true],
  ]) {
    const { id } = await practise(other.page, other.person);
    await act(other.page, other.person, `/debates/${id}/evaluation/feedback`, { fair: false, reason, share });
  }
  await other.page.context().close();
  await signUpAdmin(page);
  await open(page, '/admin/reviews');
  const row = (text) => page.getByRole('main').getByRole('listitem').filter({ hasText: text });
  await expect(row(own)).toContainText('You see the reason only.');
  await expect(row(own).getByRole('link')).toHaveCount(0);
  await row(shared).getByRole('link', { name: 'Read the debate' }).click();
  await expect(page.getByText(/teenagers fall asleep later/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Mark as reviewed' }).click();
  await confirm(page, 'What you found', 'Mark as reviewed');
  await expect(page).toHaveURL('/admin/reviews');
  await expect(row(own)).toBeVisible();
  await expect(row(shared)).toHaveCount(0);
});

test('a failed job: ids and a code, and gone with a reason (JOB-05)', async ({ page }) => {
  const id = `test-${randomUUID()}`;
  await failJob(id);
  await signUpAdmin(page);
  await open(page, '/admin/jobs');
  const job = page.getByRole('main').getByRole('listitem').filter({ hasText: id });
  await expect(async () => {
    await page.reload();
    await expect(job).toBeVisible({ timeout: 2000 });
  }).toPass();
  await expect(job).toContainText('INTERNAL_ERROR');
  await job.getByRole('button', { name: 'Discard' }).click();
  await confirm(page, 'Reason', 'Discard');
  await expect(job).toHaveCount(0);
});

test('money, switches and evaluator versions: what they show, and a wrong limit', async ({ page }) => {
  await signUpAdmin(page);
  await open(page, '/admin/spend');
  await page.getByLabel('For everybody, per day').fill('a lot');
  await page.getByRole('button', { name: 'Change limits' }).click();
  await expect(page.getByText(/Use a number from 0/)).toBeVisible();
  await area(page, 'Switches');
  const voices = page.getByRole('switch', { name: 'Voices' });
  await expect(voices).toBeChecked();
  await voices.click();
  // Nothing changes before a reason was given, and Cancel leaves it as it is.
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(voices).toBeChecked();
  await area(page, 'Evaluator');
  await expect(page.getByText('In use', { exact: true })).toBeVisible();
  await expect(page.getByText('Not calibrated yet.').first()).toBeVisible();
});
