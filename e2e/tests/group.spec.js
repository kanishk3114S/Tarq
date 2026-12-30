import { API_ORIGIN } from '../ports.mjs';
import { makeDebate, signUp, usageOf } from './people.js';
import { expect, open, test } from './test.js';

// Refused requests are part of these journeys, and browsers print every one of them.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
test.beforeEach(() => test.slow());

const POINTS = [
  'A later start helps because teenagers sleep later, and a rested class learns more in less time.',
  'Basalt, who exactly pays the cost? A bus that leaves one hour later burns the same fuel as before.',
  'Even if a few families need another plan, one more hour of sleep helps every student in the class.',
];
const setup = async (page, changes = {}) => {
  await page.addInitScript(() => window.localStorage.setItem('tarq-mic-checked', 'yes'));
  const person = await signUp(page);
  const { config, ...rest } = changes;
  const { id } = await makeDebate(page, person, {
    mode: 'group',
    difficulty: 'intermediate',
    input_mode: 'text',
    config: { rounds: 4, agent_voice: false, ...config },
    ...rest,
  });
  await open(page, `/app/debate/${id}`);
  await page.getByRole('button', { name: 'Start debate' }).click();
  return { person, id };
};
const button = (page, name) => page.getByRole('button', { name, exact: true });
const field = (page) => page.getByRole('textbox', { name: 'Your contribution' });
const mine = (page) => expect(button(page, 'Pass')).toBeVisible({ timeout: 25_000 });
const round = (page, now, of = 4) =>
  expect(page.getByText(`Round ${now} of ${of}`, { exact: true }).first()).toBeVisible({ timeout: 25_000 });
const say = async (page, text) => {
  await mine(page);
  await field(page).fill(text);
  await button(page, 'Send').click();
};

test('GROUP from the welcome to the report: hand, mention, quote, voice, two passes, summary (Journey 5)', async ({
  page,
}) => {
  const { person, id } = await setup(page);
  // Everybody is introduced by the moderator, and both agents say what they are.
  await expect(page.getByText(/stand-in speaker/).first()).toBeVisible({ timeout: 20_000 });
  await mine(page);
  await round(page, 1);
  const people = page.getByRole('list', { name: 'Who is in the discussion' });
  await expect(people.getByRole('listitem')).toHaveCount(3);
  await expect(page.getByRole('timer')).toHaveText(/^1:\d\d$/);

  // Raising the hand while an agent writes makes the person next (GROUP-02).
  await say(page, `${POINTS[0]} slowthinker`);
  await expect(page.getByText(/^(Axiom|Basalt) is writing$/)).toBeVisible();
  await button(page, 'Raise hand').click();
  await expect(button(page, 'Lower hand')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('You are next, after this message.')).toBeVisible();
  // What the server knows is all there again after a reload (EVENT-02).
  await page.reload();
  await expect(button(page, 'Lower hand')).toBeVisible();
  await mine(page);
  const spoke = await page.evaluate(() => document.querySelectorAll('main article, [role=group] article').length);
  expect(spoke).toBeGreaterThan(0);

  // A mention: Basalt answers, whoever's turn it would be (GROUP-05).
  await page.getByRole('button', { name: 'Ask Basalt' }).click();
  await say(page, POINTS[1]);
  await expect(page.getByText(/You said: Basalt, who exactly pays/).first()).toBeVisible({ timeout: 20_000 });
  await mine(page);

  // Quote a message, and answer it by voice. The words are shown before anybody else gets them (GROUP-06).
  await page.getByRole('button', { name: 'Quote Basalt' }).last().click();
  await expect(page.getByText('Answering Basalt')).toBeVisible();
  await page.getByRole('button', { name: 'Speak instead' }).click();
  await page.getByRole('button', { name: 'Hold to speak' }).hover();
  await page.mouse.down();
  await expect(page.getByRole('button', { name: 'Let go to finish' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  const heard = page.getByRole('region', { name: 'Is this what you said?' });
  await expect(heard).toBeVisible({ timeout: 20_000 });
  // The time runs, so the buttons are in sight without scrolling, also on a small phone.
  await expect(heard.getByRole('button', { name: 'Send' })).toBeInViewport({ ratio: 1 });
  await heard.getByRole('button', { name: 'Edit' }).click();
  await heard.getByRole('textbox', { name: 'Your words' }).fill(POINTS[2]);
  await heard.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(/You said: Even if a few families/).first()).toBeVisible({ timeout: 20_000 });

  // Two passes in a row, and the moderator asks (GROUP-08).
  await mine(page);
  await button(page, 'Pass').click();
  await mine(page);
  await button(page, 'Pass').click();
  await expect(
    page.getByRole('region', { name: 'The debate' }).getByText('Moderator', { exact: true }).last(),
  ).toBeVisible();

  // However many rounds are left, the end is a summary of the person and one line of each agent.
  const summary = page.getByRole('heading', { name: 'Sum up the discussion' });
  await expect(async () => {
    if (await summary.isVisible()) return;
    if (await button(page, 'Pass').isVisible()) await button(page, 'Pass').click();
    await expect(summary).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expect(summary).toBeInViewport();
  await expect(page.getByRole('timer')).toHaveText(/^(1:00|0:\d\d)$/);
  await button(page, 'Write instead').click();
  await page
    .getByRole('textbox', { name: 'Your summary' })
    .fill('More sleep for every student is worth one new bus plan.');
  await button(page, 'Send').click();

  await expect(page).toHaveURL(/\/app\/debate\/dbt_\w+\/report$/, { timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'How the discussion moved because of you' })).toBeVisible();
  const timeline = page.getByRole('list', { name: 'Turn by turn' });
  await expect(timeline.getByText('Axiom', { exact: true }).first()).toBeVisible();
  await expect(timeline.getByText('Moderator', { exact: true }).first()).toBeVisible();
  expect((await usageOf(person)).filter((purpose) => purpose === 'evaluation')).toHaveLength(1);

  // Nobody else can see it, or move it (SEC-01).
  const stranger = await page.context().browser().newPage();
  const other = await signUp(stranger);
  const headers = { authorization: `Bearer ${other.token}`, 'x-tarq-client': 'web' };
  for (const path of ['room', 'turns', 'evaluation'])
    expect((await stranger.request.get(`${API_ORIGIN}/api/v1/debates/${id}/${path}`, { headers })).status()).toBe(404);
  await stranger.close();
});

test('GROUP by voice: what was heard goes out by itself after five seconds, once (GROUP-06)', async ({ page }) => {
  await setup(page, { input_mode: 'voice', config: { rounds: 3 } });
  await mine(page);
  await page.getByRole('button', { name: 'Hold to speak' }).hover();
  await page.mouse.down();
  await expect(page.getByRole('button', { name: 'Let go to finish' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  const heard = page.getByRole('region', { name: 'Is this what you said?' });
  await expect(heard.getByText(/Goes out in \d seconds/)).toBeVisible({ timeout: 20_000 });
  await expect(heard).toHaveCount(0, { timeout: 12_000 });
  await expect(page.getByText(/You said: I chose my side/).first()).toBeVisible({ timeout: 20_000 });
});

test('a lost message, one that comes again, and too little for a score (FAIL, GROUP-11)', async ({ page }) => {
  await setup(page, { config: { rounds: 3 } });
  await say(page, `${POINTS[0]} lostthread`);
  await expect(page.getByRole('heading', { name: /(Axiom|Basalt) lost the thread/ })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/What you said is safe/)).toBeVisible();
  await button(page, 'I go next').click();
  await mine(page);
  await button(page, 'End debate').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End debate' }).click();
  await expect(page.getByText('Not enough contributions for a score')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('heading', { name: 'What the discussion covered' })).toBeVisible();
  await expect(page.getByText(/later start helps/).first()).toBeVisible();
});

test('reading further up stays where it is, and one button leads to the newest message (ROOM-07)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 560 });
  await setup(page);
  await mine(page);
  const room = page.locator('[data-room-scroll]');
  const top = () => room.evaluate((box) => box.scrollTop);
  const jump = button(page, 'Jump to latest');
  await expect(jump).toBeHidden();
  await room.evaluate((box) => box.scrollTo({ top: 0, behavior: 'instant' }));
  await expect(jump).toBeInViewport({ ratio: 1 });

  const messages = room.locator('article');
  const before = await messages.last().textContent();
  await button(page, 'Pass').click();
  await expect(messages.last()).not.toHaveText(before, { timeout: 25_000 });
  await mine(page);
  expect(await top()).toBe(0);
  await jump.click();
  await expect(jump).toBeHidden();
  await expect(messages.last()).toBeInViewport();
});
