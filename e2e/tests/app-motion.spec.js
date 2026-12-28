import { codeFor, makeDebate, signUp } from './people.js';
import { expect, open, test } from './test.js';

// The browser itself reports the 401 of a wrong code.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });

/** The moving parts of the app (ADR-0031). Positions are read back, because a class says nothing about movement. */
const marker = (page) =>
  page.evaluate(() => {
    const box = (element) => element.getBoundingClientRect();
    const nav = document.querySelector('nav[aria-label="Main"]');
    const [light, open] = [box(nav.querySelector('.places-marker')), box(nav.querySelector('[aria-current="page"]'))];
    return Math.round(Math.hypot(light.x + light.width / 2 - open.x - open.width / 2, light.y - open.y));
  });

const light = (page) => page.evaluate(() => getComputedStyle(document.querySelector('.ambient'), '::before').transform);

test('the marker slides to the open place, and the light follows a mouse and nothing else', async ({ page }) => {
  await signUp(page);
  await open(page, '/app');
  await expect.poll(() => marker(page)).toBeLessThanOrEqual(2);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Progress' }).click();
  await expect(page).toHaveURL('/app/progress');
  await expect.poll(() => marker(page)).toBeLessThanOrEqual(2);

  const before = await light(page);
  const { width, height } = page.viewportSize();
  await page.mouse.move(width - 20, height - 20);
  if (width < 768) {
    await page.waitForTimeout(300);
    expect(await light(page)).toBe(before);
  } else await expect.poll(() => light(page)).not.toBe(before);
});

test('Undo shows the time that is left, and waits while it is looked at', async ({ page }) => {
  await makeDebate(page, await signUp(page));
  await open(page, '/app/history');
  await page.getByRole('button', { name: /^Delete:/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  const left = page.locator('.time-left');
  await expect(left).toBeAttached();
  const running = () => left.evaluate((bar) => getComputedStyle(bar).animationPlayState);
  await page.getByRole('button', { name: 'Undo' }).focus();
  expect(await running()).toBe('paused');
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`a wrong code shakes the cells only when movement is welcome (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    const person = await signUp(page);
    await open(page, '/app/settings/account');
    await page.getByRole('button', { name: 'Delete my account' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
    const wrong = (await codeFor(person.email, 2)) === '000000' ? '000001' : '000000';
    // The shake is started by the app, not by a stylesheet, so its calls are counted.
    await dialog.evaluate((element) => {
      const { animate } = Element.prototype;
      window.shaken = 0;
      Element.prototype.animate = function (...how) {
        if (element.contains(this)) window.shaken += 1;
        return animate.apply(this, how);
      };
    });
    await dialog.getByLabel('Six-digit code').fill(wrong);
    await dialog.getByRole('button', { name: /^Delete/ }).click();
    await expect(dialog.getByRole('alert')).not.toBeEmpty();
    expect(await page.evaluate(() => window.shaken)).toBe(reducedMotion === 'reduce' ? 0 : 1);
  });
}
