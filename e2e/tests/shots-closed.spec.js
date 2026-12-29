import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { signUp } from './people.js';
import { expect, open, test } from './test.js';

// Pictures of a copy of everything, and of what somebody sees when nothing new can start. Like shots.spec.js.
const folder = fileURLToPath(new URL(`../../docs/phase-reports/screenshots/${process.env.SHOTS}/`, import.meta.url));
const sizes = { desktop: { width: 1280, height: 720 }, phone: { width: 360, height: 800 } };
test.use({ reducedMotion: 'reduce', allowedErrors: [[/Failed to load resource/], { option: true }] });
test.beforeAll(() => mkdirSync(folder, { recursive: true }));

const take = async (page, path, name, ready) => {
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    await open(page, path);
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    await ready();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${folder}${name}-${size}.png`, fullPage: true });
  }
};

test('a copy of everything', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/settings/privacy');
  await page.getByRole('button', { name: /copy/i }).first().click();
  const download = page.getByRole('button', { name: /Download/ });
  await expect(download).toBeVisible({ timeout: 20_000 });
  await take(page, '/app/settings/privacy', 'export-ready', () => expect(download).toBeVisible());
});

for (const [reason, words] of [
  ['paused', /taking a break/],
  ['full', /used what it can spend today/],
]) {
  test(`setup when it is ${reason}`, async ({ page }) => {
    await signUp(page);
    // Only this browser sees it, so pictures of other pages can be taken at the same time.
    await page.route('**/api/v1/debates/setup', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      for (const mode of Object.values(json.data.modes)) Object.assign(mode, { available: false, reason });
      await route.fulfill({ response, json });
    });
    await take(page, '/app/debate/new?mode=duo', `setup-${reason}`, () =>
      expect(page.getByText(words).first()).toBeVisible(),
    );
  });
}
