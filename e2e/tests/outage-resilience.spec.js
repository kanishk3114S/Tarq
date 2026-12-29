import { randomUUID } from 'node:crypto';
import { API_ORIGIN, WEB_ORIGIN } from '../ports.mjs';
import { act, makeDebate, practise, signUp, signUpAdmin } from './people.js';
import { expect, open, test } from './test.js';

// Journey 12: what somebody sees when TARQ itself is the problem. Switches and limits are for everybody, so this file runs
// alone, after everything else, and each test puts back what it changed.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
test.describe.configure({ mode: 'serial' });

const REASON = 'Journey 12 of the browser tests';
const POINTS = [
  'A later start helps because teenagers sleep later, and a rested class learns more in less time.',
  'Even if buses cost more, one more hour of sleep is worth more to a student than a cheaper bus.',
];
const DUO = {
  mode: 'duo',
  difficulty: 'intermediate',
  input_mode: 'text',
  config: { rounds: 3, personality: 'challenging', voice: null, speed: 1 },
};

let admin;
let office;
test.beforeAll(async ({ browser }) => {
  const context = await browser.newContext();
  office = await context.newPage();
  admin = await signUpAdmin(office);
});
test.afterAll(async () => {
  await limit(null);
  for (const key of ['mode_duo', 'provider_fake']) await turn(key, true);
  await office.context().close();
});

const put = async (path, data) => {
  const headers = { origin: WEB_ORIGIN, 'x-tarq-client': 'web', authorization: `Bearer ${admin.token}` };
  const response = await office.request.put(`${API_ORIGIN}/api/v1/admin${path}`, { data, headers });
  expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
};
/** The most TARQ may spend today, in rupees. */
const limit = (rupees) =>
  put('/spend/caps', { per_debate_ceiling_inr: 40, global_daily_cap_inr: rupees, reason: REASON });
const turn = (key, on) => put(`/switches/${key}`, { on, reason: REASON });

const start = (page) => page.getByRole('button', { name: 'Start debate' });
const answer = async (page, text) => {
  const field = page.getByRole('textbox', { name: 'Your answer' });
  await expect(field).toBeEnabled({ timeout: 20_000 });
  await field.fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
};
const left = async (page, person, mode) => {
  const headers = { authorization: `Bearer ${person.token}` };
  const answered = await page.request.get(`${API_ORIGIN}/api/v1/users/me/quota`, { headers });
  return (await answered.json()).data[mode].left;
};

test('the spend cap: nothing new starts, what runs goes on, and nothing is counted (COST-03, Journey 12)', async ({
  page,
  browser,
}) => {
  test.slow();
  // Somebody is in the middle of a debate.
  const context = await browser.newContext();
  const running = await context.newPage();
  const other = await signUp(running);
  const { id } = await makeDebate(running, other, DUO);
  await open(running, `/app/debate/${id}`);
  await start(running).click();
  await answer(running, POINTS[0]);

  // Somebody else has the setup open, with a Start button, at the moment the money runs out.
  const person = await signUp(page);
  await open(page, '/app/debate/new?mode=solo');
  await expect(start(page)).toBeEnabled();
  const before = await left(page, person, 'solo');
  await limit(0);
  await start(page).click();
  await expect(page.getByText(/used what it can spend today. New debates open again tomorrow/).first()).toBeVisible();
  await expect(page).toHaveURL(/\/app\/debate\/new/);
  expect(await left(page, person, 'solo')).toBe(before);

  // From now on there is no Start to press, and saving still works.
  await open(page, '/app/debate/new?mode=solo');
  await expect(page.getByText(/used what it can spend today/).first()).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page).toHaveURL(/\/app\/debate\/dbt_\w+$/);
  await start(page).click();
  await expect(page.getByText(/used what it can spend today/).first()).toBeVisible();

  // Whoever was talking may finish.
  await expect(running.getByText('Round 2 of 3', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await answer(running, POINTS[1]);
  await expect(running.getByText('Round 3 of 3', { exact: true }).first()).toBeVisible({ timeout: 20_000 });
  await context.close();

  await limit(null);
  await page.reload();
  await start(page).click();
  await expect(page.getByRole('button', { name: 'Tap to speak' }).or(page.getByRole('heading')).first()).toBeVisible();
  await expect.poll(() => left(page, person, 'solo')).toBe(before - 1);
});

test('one mode is taken off: it says so, and the others stay open (FAIL-02)', async ({ page }) => {
  await signUp(page);
  await turn('mode_duo', false);
  await open(page, '/app/debate/new?mode=duo');
  await expect(page.getByText(/^DUO is taking a break/)).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  await expect(page.getByText(/coming soon/i)).toHaveCount(0);
  await open(page, '/app/debate/new?mode=solo');
  await expect(start(page)).toBeEnabled();
  await turn('mode_duo', true);
});

test('the model is away: no debate begins, an answer is kept, and trying again is safe (Journey 12)', async ({
  page,
}) => {
  test.setTimeout(150_000);
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, DUO);
  await open(page, `/app/debate/${id}`);
  await start(page).click();
  await expect(page.getByRole('textbox', { name: 'Your answer' })).toBeEnabled({ timeout: 20_000 });

  await turn('provider_fake', false);
  // Another debate would stop after its first words, so it does not begin, and today's count stays as it is.
  const context = await page.context().browser().newContext();
  const late = await context.newPage();
  const second = await signUp(late);
  const before = await left(late, second, 'solo');
  await open(late, '/app/debate/new?mode=solo');
  await start(late).click();
  await expect(late.getByText(/taking a short break/).first()).toBeVisible();
  expect(await left(late, second, 'solo')).toBe(before);
  await context.close();

  // The worker reads the switches every 30 seconds, like any other process.
  await page.waitForTimeout(31_000);
  await answer(page, POINTS[0]);
  await expect(page.getByRole('heading', { name: 'Your opponent lost the thread' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/What you said is safe/)).toBeVisible();
  await expect(page.getByText('Round 2 of 3', { exact: true })).toHaveCount(0);

  await turn('provider_fake', true);
  await page.waitForTimeout(31_000);
  await page.reload();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Round 2 of 3', { exact: true }).first()).toBeVisible({ timeout: 25_000 });
  // Said once, kept once, answered once.
  const headers = { authorization: `Bearer ${person.token}` };
  const { data } = await (await page.request.get(`${API_ORIGIN}/api/v1/debates/${id}/turns`, { headers })).json();
  expect(data.turns.filter(({ content }) => content === POINTS[0])).toHaveLength(1);
  expect(data.turns.filter(({ participant }) => participant !== 'user')).toHaveLength(2);
});

test('the day is used up: how many, until when, and what still works (SETUP-05, Journey 12)', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  for (let index = 0; index < 3; index += 1) await practise(page, person);
  await open(page, '/app/debate/new?mode=solo');
  await expect(page.getByText(/^No SOLO debates left today\. More at /)).toBeVisible();
  await expect(start(page)).toBeDisabled();
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page).toHaveURL(/\/app\/debate\/dbt_\w+$/);
  await expect(page.getByText(/^No SOLO debates left today\. More at /)).toBeVisible();
  // The button is only a courtesy. The server says no as well, however often it is asked.
  const headers = { origin: WEB_ORIGIN, 'x-tarq-client': 'web', authorization: `Bearer ${person.token}` };
  const id = new URL(page.url()).pathname.split('/').at(-1);
  for (let index = 0; index < 2; index += 1) {
    const refused = await page.request.post(`${API_ORIGIN}/api/v1/debates/${id}/start`, {
      headers: { ...headers, 'idempotency-key': randomUUID() },
      data: { version: 1 },
    });
    expect([refused.status(), (await refused.json()).error.code]).toEqual([429, 'QUOTA_EXCEEDED']);
  }
  await open(page, '/app/debate/new?mode=duo');
  await expect(page.getByText(/^2 of 2 DUO debates left today$/)).toBeVisible();
  await expect(start(page)).toBeEnabled();
  await act(page, person, `/debates/${id}/cancel`, { version: 1 });
});
