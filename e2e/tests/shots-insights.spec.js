import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { act, addMissing, addPractice, addSpeech, practise, signUp } from './people.js';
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
  await take(page, '/app/progress', 'speech-empty', {
    before: () => page.getByRole('tab', { name: 'Speech' }).click(),
  });
  await addSpeech(person);
  await take(page, '/app/progress', 'progress-speech', {
    before: async () => {
      await page.getByRole('tab', { name: 'Speech' }).click();
      await expect(page.getByText(/You usually speak at/)).toBeVisible();
    },
  });
  await take(page, '/app/settings/notifications', 'settings-messages');
});

test('a repair, and the other side', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await practise(page, person);
  await take(page, `/app/debate/${id}/report`, 'report-next');
  const repair = await page.getByRole('link', { name: 'Repair an argument' }).getAttribute('href');
  await take(page, repair, 'repair-write');
  await take(page, repair, 'repair-speak', {
    before: () => page.getByRole('button', { name: 'Speak instead' }).click(),
  });
  await page.reload();
  await page
    .getByLabel('Your argument, again')
    .fill('A later start helps, because teenagers sleep longer. For example, my school tried it and marks went up.');
  await page.getByRole('button', { name: 'Check it' }).click();
  await expect(page.getByRole('heading', { name: 'What changed' })).toBeVisible({ timeout: 20_000 });
  await take(page, repair, 'repair-done');
  const other = await act(page, person, `/debates/${id}/repeat`, { switch_side: true });
  await take(page, `/app/debate/new?draft=${other.id}`, 'setup-other-side');
  await act(page, person, `/debates/${other.id}/start`, { version: other.version });
  const content =
    'Schools should not start later. Sleep matters, and teenagers do fall asleep late, that is true. But parents go to work early, so a later start leaves children alone. For example, my neighbour cannot change her shift. Buses would also run twice, which costs money that schools need.';
  await act(page, person, `/debates/${other.id}/turns`, { input_type: 'text', content });
  await act(page, person, `/debates/${other.id}/evaluation`, { transcript_checked: true });
  await open(page, `/app/debate/${other.id}`);
  await expect(page).toHaveURL(/\/report$/, { timeout: 25_000 });
  await expect(page.getByText(/^(Treated fairly|Treated in part|Left out)$/).first()).toBeVisible({ timeout: 20_000 });
  await take(page, `/app/debate/${other.id}/report`, 'report-other-side');
});

test('the argument map', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await practise(page, person);
  await addMissing(person);
  await take(page, `/app/debate/${id}/map`, 'argument-map');
  await take(page, `/app/debate/${id}/map`, 'argument-outline', {
    before: () => page.getByText('Outline', { exact: true }).click(),
  });
});
