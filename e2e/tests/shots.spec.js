import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { codeFor, makeDebate, makeEditor, runDebate, signUp } from './people.js';
import { expect, open, test } from './test.js';

const folder = fileURLToPath(new URL(`../../docs/phase-reports/screenshots/${process.env.SHOTS}/`, import.meta.url));
const sizes = { desktop: { width: 1280, height: 720 }, phone: { width: 360, height: 800 } };

test.use({ reducedMotion: 'reduce', allowedErrors: [[/Failed to load resource/], { option: true }] });
test.beforeAll(() => mkdirSync(folder, { recursive: true }));

/** Two frames: the page has been laid out for the new size, and what came into view has arrived. */
const settle = (page) =>
  page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    await frame();
    await frame();
    const ends = document.getAnimations().filter((one) => one.effect?.getComputedTiming().iterations !== Infinity);
    await Promise.allSettled(ends.map((one) => one.finished));
    await frame();
  });

const take = async (page, name) => {
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await settle(page);
    // As tall as the page, so what sticks to the bottom of the screen is at the bottom of the picture.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: viewport.width, height: Math.max(height, viewport.height) });
    await settle(page);
    await page.screenshot({ path: `${folder}${name}-${size}.png`, fullPage: true });
  }
};

/** A page that looks at the width when it opens gets the right one. */
const openWide = async (page, path) => {
  await page.setViewportSize(sizes.desktop);
  await open(page, path);
};

test('signing in', async ({ page }) => {
  for (const name of ['register', 'login', 'forgot-password']) {
    await open(page, `/${name}`);
    await take(page, name);
  }
  await open(page, '/register');
  await page.getByRole('button', { name: 'Create account' }).click();
  await take(page, 'register-problems');
  await page.getByLabel('Full name').fill('Asha Rao');
  await page.getByLabel('Email').fill('asha.shots@example.test');
  await page.getByLabel('Password', { exact: true }).fill('river stone lamp');
  await page.getByRole('checkbox', { name: /18 or older/ }).check();
  await page.getByRole('checkbox', { name: /accept the terms/ }).check();
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Six-digit code').fill('123');
  await take(page, 'verify');
  await open(page, '/forgot-password');
  await page.getByLabel('Email').fill('asha.shots@example.test');
  await page.getByRole('main').getByRole('button').last().click();
  await expect(page.getByLabel('Six-digit code')).toBeVisible();
  await take(page, 'reset-password');
});

test('the first questions', async ({ page }) => {
  await signUp(page, { onboarded: false });
  await open(page, '/app/onboarding');
  await take(page, 'onboarding-name');
  await page.getByRole('button', { name: 'Next' }).click();
  await take(page, 'onboarding-language');
  await page.getByRole('button', { name: 'Next' }).click();
  await take(page, 'onboarding-goals');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await take(page, 'onboarding-done');
});

test('settings', async ({ page }) => {
  await signUp(page);
  for (const name of ['account', 'security', 'debate', 'audio', 'privacy', 'accessibility']) {
    await open(page, `/app/settings/${name}`);
    await take(page, `settings-${name}`);
  }
});

test('before the first debate', async ({ page }) => {
  await signUp(page);
  await openWide(page, '/app');
  await take(page, 'home-empty');
  await openWide(page, '/app/history');
  await take(page, 'history-empty');
  await openWide(page, '/app/progress');
  await take(page, 'progress-empty');
  await page.getByRole('switch', { name: 'Show an example' }).check();
  await take(page, 'progress-example');
});

test('setting up', async ({ page }) => {
  await signUp(page);
  await openWide(page, '/app/debate/new?mode=solo');
  for (const side of ['Against', 'Explore', 'For']) {
    await page.getByRole('radio', { name: side, exact: true }).check();
    await take(page, `setup-solo-${side.toLowerCase()}`);
  }
  for (const mode of ['solo', 'duo', 'group']) {
    await openWide(page, `/app/debate/new?mode=${mode}`);
    await expect(page.getByText('Background and arguments')).toBeVisible();
    await take(page, `setup-${mode}`);
    await page.setViewportSize(sizes.phone);
    await open(page, `/app/debate/new?mode=${mode}`);
    await expect(page.getByText('Background and arguments')).toBeVisible();
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: sizes.phone.width, height });
    await settle(page);
    await page.screenshot({ path: `${folder}setup-${mode}-phone.png`, fullPage: true });
  }
});

test('debates', async ({ page }) => {
  const person = await signUp(page);
  await makeDebate(page, person);
  await makeDebate(page, person, {
    mode: 'duo',
    user_position: 'against',
    config: { rounds: 5, personality: 'friendly', voice: null, speed: 1 },
  });
  const { id } = await makeDebate(page, person);
  await openWide(page, `/app/debate/${id}`);
  await take(page, 'debate-draft');
  await runDebate(person);
  await openWide(page, `/app/debate/${id}`);
  await take(page, 'debate-running');
  await openWide(page, '/app');
  await take(page, 'home');
  await openWide(page, '/app/history');
  await take(page, 'history');
  await openWide(page, '/app/history?mode=solo&status=draft&category=technology');
  await take(page, 'history-filters');
});

test('a screen that failed and the topic editor', async ({ page }) => {
  const person = await signUp(page);
  await page.route('**/api/v1/dashboard', (route) => route.abort());
  await openWide(page, '/app');
  await take(page, 'home-error');
  await makeEditor(person);
  await openWide(page, '/admin/topics');
  await take(page, 'admin-step-up');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Six-digit code').fill(await codeFor(person.email, 2));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible();
  await take(page, 'admin-topics');
  await page.getByRole('main').locator('a[href*="/admin/topics/top_"]').first().click();
  await expect(page.getByLabel('Address')).toBeVisible();
  await take(page, 'admin-topic');
});
