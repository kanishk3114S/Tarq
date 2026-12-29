import { readFile } from 'node:fs/promises';
import { API_ORIGIN, STORAGE_ORIGIN } from '../ports.mjs';
import { unzip } from '../../services/api/test/unzip.js';
import { act, codeFor, endGrace, leftovers, mailTo, makeDebate, marksOf, practise, signUp } from './people.js';
import { expect, open, test } from './test.js';

test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
const BETTER =
  'A later start helps because teenagers sleep longer. For example, my school tried it and marks went up, which shows that it works.';

test('take everything along, then leave nothing behind (Journey 10)', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  await page.addInitScript(() => window.localStorage.setItem('tarq-mic-checked', 'yes'));

  // One written debate with its report and a second try.
  const written = await practise(page, person);
  await open(page, `/app/debate/${written.id}/report`);
  await page.getByRole('link', { name: 'Repair an argument' }).click();
  await page.getByLabel('Your argument, again').fill(BETTER);
  await page.getByRole('button', { name: 'Check it' }).click();
  await expect(page.getByRole('heading', { name: 'That repair landed' })).toBeVisible({ timeout: 20_000 });

  // One spoken debate whose sound is kept.
  const { id } = await makeDebate(page, person, { keep_audio: true, config: { length_minutes: 1 } });
  await open(page, `/app/debate/${id}`);
  await page.getByRole('button', { name: 'Start debate' }).click();
  await page.getByRole('button', { name: 'Tap to speak' }).click();
  await expect(page.getByRole('button', { name: 'Tap to finish' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Tap to finish' }).click();
  await page.getByRole('button', { name: 'Use this take' }).click();
  await page.getByRole('button', { name: 'Get my feedback' }).click({ timeout: 20_000 });
  await expect(page).toHaveURL(/\/app\/debate\/dbt_\w+\/report$/, { timeout: 20_000 });

  // And one with an opponent, whose memory lies in another database.
  const duo = await makeDebate(page, person, {
    mode: 'duo',
    input_mode: 'text',
    config: { rounds: 3, personality: 'challenging', voice: null, speed: 1 },
  });
  await act(page, person, `/debates/${duo.id}/start`, { version: duo.version });
  const marks = await marksOf(person.email);
  await expect.poll(async () => (await leftovers(marks)).checkpoints ?? 0, { timeout: 20_000 }).toBeGreaterThan(0);

  // The copy.
  await open(page, '/app/settings/privacy');
  await page.getByRole('button', { name: 'Prepare my copy' }).click();
  const download = page.getByRole('button', { name: 'Download' });
  await expect(download).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText(/Your copy is ready: .+(KB|MB)/)).toBeVisible();
  await expect(page.getByText(/You can ask for a new copy from/)).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), download.click()]);
  expect(file.suggestedFilename()).toBe('tarq-data.zip');
  expect(new URL(file.url()).origin).toBe(STORAGE_ORIGIN);
  const files = unzip(await readFile(await file.path()));
  const data = JSON.parse(files.get('data.json').toString());
  expect(data.profile.email).toBe(person.email);
  expect(data.debates.map((debate) => debate.id).toSorted()).toEqual([written.id, id, duo.id].toSorted());
  expect(data.repairs).toHaveLength(1);
  expect(data.recordings.length).toBeGreaterThan(0);
  for (const { file: sound } of data.recordings) expect(files.get(sound).length).toBeGreaterThan(0);
  const readable = files.get('index.html').toString();
  expect(readable).toContain('teenagers fall asleep later');
  expect(readable).not.toMatch(/<script/i);
  const letters = await mailTo(person.email);
  expect(letters.some(({ subject }) => subject === 'Your TARQ data is ready')).toBe(true);
  // It opens like any page.
  await page.setContent(readable);
  await expect(page.getByRole('heading', { level: 1, name: 'Your TARQ data' })).toBeVisible();

  // Leaving.
  const all = await marksOf(person.email);
  await open(page, '/app/settings/account');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await dialog.getByLabel('Six-digit code').fill(await codeFor(person.email, 2));
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(page).toHaveURL('/login');
  await endGrace(person.email);
  await expect
    .poll(async () => (await mailTo(person.email)).map(({ subject }) => subject), { timeout: 30_000 })
    .toContain('Your TARQ account is deleted');
  // Only jobs that were already sent still name an id, and they go after a week.
  await expect
    .poll(async () => Object.keys(await leftovers(all)).filter((place) => place !== 'outbox'), { timeout: 10_000 })
    .toEqual([]);
  const gone = await page.request.post(`${API_ORIGIN}/api/v1/auth/login`, {
    data: { email: person.email, password: person.password },
    headers: { 'x-tarq-client': 'web', origin: new URL(page.url()).origin },
  });
  expect(gone.status()).toBe(401);
});

test('a copy that could not be made says so and can be asked for again', async ({ page }) => {
  await signUp(page);
  const answer = (latest, next_at = null) => ({ data: { latest, next_at }, meta: { request_id: 'req_x' } });
  const row = {
    id: `exp_${'a'.repeat(32)}`,
    created_at: new Date().toISOString(),
    expires_at: null,
    size_bytes: null,
    recordings: null,
    recordings_left_out: null,
  };
  let status = 'preparing';
  await page.route('**/api/v1/users/me/export', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: answer({ ...row, status }) }) : route.continue(),
  );
  await open(page, '/app/settings/privacy');
  await expect(page.getByText(/Your copy is being made/)).toBeVisible();
  await expect(page.getByRole('button', { name: /copy/ })).toHaveCount(0);
  status = 'failed';
  await expect(page.getByText(/could not be made/)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Prepare a new copy' })).toBeVisible();
  status = 'expired';
  await page.reload();
  await expect(page.getByText(/deleted after 72 hours/)).toBeVisible();
});
