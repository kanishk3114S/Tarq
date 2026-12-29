import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { act, failJob, practise, signUp, signUpAdmin } from './people.js';
import { expect, open, test } from './test.js';

// Pictures of the admin areas for the phase report, like shots.spec.js.
const folder = fileURLToPath(new URL(`../../docs/phase-reports/screenshots/${process.env.SHOTS}/`, import.meta.url));
const sizes = { desktop: { width: 1280, height: 720 }, phone: { width: 360, height: 800 } };
test.use({ reducedMotion: 'reduce', allowedErrors: [[/Failed to load resource/], { option: true }] });
test.beforeAll(() => mkdirSync(folder, { recursive: true }));

test('every admin area', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const own = await (await browser.newContext()).newPage();
  const other = await signUp(own);
  const { id } = await practise(own, other);
  const reason = 'It missed the example about my own class.';
  await act(own, other, `/debates/${id}/evaluation/feedback`, { fair: false, reason, share: true });
  await own.context().close();
  await failJob('evl_example');
  await signUpAdmin(page);
  const take = async (path, name, before = async () => {}) => {
    for (const [size, viewport] of Object.entries(sizes)) {
      await page.setViewportSize(viewport);
      await open(page, path);
      await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
      await before();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200);
      await page.screenshot({ path: `${folder}${name}-${size}.png`, fullPage: true });
    }
  };
  for (const area of ['topics', 'daily', 'jobs', 'spend', 'switches', 'evaluator', 'reviews'])
    await take(`/admin/${area}`, `admin-${area}`);
  await take('/admin/users', 'admin-user', async () => {
    await page.getByLabel('Email, id or username').fill(other.email);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.locator('a[href^="/admin/users/"]').click();
    await expect(page.getByText(other.email)).toBeVisible();
  });
  await take('/admin/reviews', 'admin-review', async () => {
    await page.getByRole('link', { name: 'Read the debate' }).first().click();
    await expect(page.getByRole('heading', { name: 'What was said' })).toBeVisible();
  });
  await take('/admin/switches', 'admin-reason', async () => {
    await page.getByRole('switch', { name: 'Voices' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });
});
