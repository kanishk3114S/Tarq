import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { addPractice, practise, signUp } from './people.js';
import { expect, open, test } from './test.js';

// Pictures of practice over time for the phase reports, like shots.spec.js.
const folder = fileURLToPath(new URL(`../../docs/phase-reports/screenshots/${process.env.SHOTS}/`, import.meta.url));
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 360, height: 780 } };

test.use({ reducedMotion: 'reduce', allowedErrors: [[/Failed to load resource/], { option: true }] });
test.beforeAll(() => mkdirSync(folder, { recursive: true }));
test.beforeEach(() => test.slow());

/** The page in both sizes, each loaded at that size. `before` brings it into the state the picture is of. */
const take = async (page, path, name, { long = true, before = async () => {} } = {}) => {
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    await open(page, path);
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    await before(page);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${folder}${name}-${size}.png`, fullPage: long });
  }
};

test('progress, home, daily, messages', async ({ page }) => {
  const person = await signUp(page);
  await take(page, '/app/daily', 'daily-open');
  const daily = await page.getByRole('link', { name: 'Take it on' }).getAttribute('href');
  const topicId = new URL(daily, page.url()).searchParams.get('topic');
  await practise(page, person, { topic: { topic_id: topicId } });
  await addPractice(person);
  await take(page, '/app', 'inbox', {
    long: false,
    before: async () => {
      await page.getByRole('button', { name: /^Messages/ }).click();
      await expect(page.getByRole('dialog', { name: 'Messages' })).toBeVisible();
    },
  });
  await take(page, '/app', 'home-practised');
  await take(page, '/app/daily', 'daily-done');
  await take(page, '/app/progress', 'progress-reasoning');
  await take(page, '/app/settings/notifications', 'settings-messages');
});
