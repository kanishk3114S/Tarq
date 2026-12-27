import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { signUp } from './people.js';
import { expect, open, test } from './test.js';

const folder = fileURLToPath(new URL(`../../docs/phase-reports/screenshots/${process.env.SHOTS}/`, import.meta.url));
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 360, height: 800 } };

test.use({ reducedMotion: 'reduce' });
test.beforeAll(() => mkdirSync(folder, { recursive: true }));

const take = async (page, name) => {
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    // As tall as the page, so what sticks to the bottom of the screen is at the bottom of the picture.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: viewport.width, height: Math.max(height, viewport.height) });
    await page.screenshot({ path: `${folder}${name}-${size}.png`, fullPage: true });
  }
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
  for (const name of ['account', 'security', 'debate', 'privacy', 'accessibility']) {
    await open(page, `/app/settings/${name}`);
    await take(page, `settings-${name}`);
  }
});
