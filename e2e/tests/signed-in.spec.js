import { makeDebate, newPerson, practise, signUp } from './people.js';
import { expect, open, test } from './test.js';

// Safari's engine behind the sign-in. It has no pretend microphone, so everything here is written. Speaking on a real
// iPhone is on the list for people (PRD 57, "Real devices").
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
test.beforeEach(() => test.slow());

const ARGUMENT = [
  'Schools should start later in the morning because teenagers fall asleep later than adults do.',
  'For example, in my own class the first lesson is the one where nobody answers and half of us are still half asleep.',
  'Some people say that parents must go to work early, but older students can travel alone, so that cost is small.',
  'In the end a later start costs little and gives every student one more hour in which they can really learn.',
].join(' ');
const button = (page, name) => page.getByRole('button', { name, exact: true });
/** Nothing sticks out, and every field is big enough that Safari does not zoom in. */
const fits = async (page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll('input:not([type=checkbox],[type=radio],[type=range]), textarea, select'))
      .filter((field) => field.getClientRects().length && parseFloat(getComputedStyle(field).fontSize) < 16)
      .map((field) => field.outerHTML.slice(0, 120)),
  );
  expect(small).toEqual([]);
};
const enter = async (page, id) => {
  await open(page, `/app/debate/${id}`);
  await fits(page);
  await button(page, 'Start debate').click();
};

test('signing in by hand, home, a new setup, and still signed in after a reload', async ({ page, browser }) => {
  const person = newPerson();
  const context = await browser.newContext();
  await signUp(await context.newPage(), { person });
  await context.close();
  await open(page, '/login');
  await fits(page);
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(person.password);
  await button(page, 'Sign in').click();
  await expect(page).toHaveURL('/app');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await fits(page);
  await page.reload();
  await expect(page).toHaveURL('/app');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await open(page, '/app/debate/new');
  await expect(button(page, 'Start debate')).toBeEnabled();
  await fits(page);
});

test('SOLO in writing, to the report', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, { input_mode: 'text' });
  await enter(page, id);
  await page.getByRole('textbox', { name: 'Your argument' }).fill(ARGUMENT);
  await fits(page);
  await button(page, 'Get my feedback').click();
  await expect(page).toHaveURL(/\/report$/, { timeout: 25_000 });
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await fits(page);
});

test('DUO: a round, with the answer arriving live', async ({ page }) => {
  const person = await signUp(page);
  const config = { rounds: 3, personality: 'challenging', voice: null, speed: 1 };
  const { id } = await makeDebate(page, person, { mode: 'duo', input_mode: 'text', config });
  await enter(page, id);
  const field = page.getByRole('textbox', { name: 'Your answer' });
  const text = 'A later start helps because teenagers sleep later, and a rested class learns more in less time.';
  await expect(page.getByText('Your turn', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(field).toBeEnabled({ timeout: 20_000 });
  await field.fill(text);
  await expect(field).toHaveValue(text);
  await fits(page);
  await button(page, 'Send').click();
  await expect(page.getByText('Round 2 of 3', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
});

test('GROUP: the welcome, and a contribution', async ({ page }) => {
  const person = await signUp(page);
  const config = { rounds: 4, agent_voice: false };
  const { id } = await makeDebate(page, person, { mode: 'group', input_mode: 'text', config });
  await enter(page, id);
  await expect(button(page, 'Pass')).toBeVisible({ timeout: 25_000 });
  await fits(page);
  const words = 'A later start helps because a rested class learns more in less time.';
  await page.getByRole('textbox', { name: 'Your contribution' }).fill(words);
  await button(page, 'Send').click();
  await expect(page.getByText(/You said: A later start helps/).first()).toBeVisible({ timeout: 20_000 });
});

test('progress after a debate', async ({ page }) => {
  await practise(page, await signUp(page));
  await open(page, '/app/progress');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByText('1 of 3 scored debates', { exact: true })).toBeVisible();
  await fits(page);
});
