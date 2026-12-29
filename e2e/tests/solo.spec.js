import { API_ORIGIN, STORAGE_ORIGIN } from '../ports.mjs';
import { isStored, makeDebate, practise, signUp, usageOf } from './people.js';
import { expect, open, test } from './test.js';

// Refused requests are part of these journeys, and browsers print every one of them.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
const API = `${API_ORIGIN}/api/v1`;

const ARGUMENT = [
  'Schools should start later in the morning because teenagers fall asleep later than adults do.',
  'For example, in my own class the first lesson is the one where nobody answers and half of us are still half asleep.',
  'Some people say that parents must go to work early, but older students can travel alone, so that cost is small.',
  'In the end a later start costs little and gives every student one more hour in which they can really learn.',
].join(' ');
/** Long enough to count for progress. */
const LONG_ARGUMENT = [
  ARGUMENT,
  'A rule like this also has to be fair, and it is, because it helps those who live far away the most.',
  'If a school worries about sports in the afternoon, it can shorten the longest break by a few minutes each day.',
].join(' ');

/** Past the check of the microphone, which is tried in a test of its own. */
const micIsKnown = (page) => page.addInitScript(() => window.localStorage.setItem('tarq-mic-checked', 'yes'));
const start = async (page, id) => {
  await open(page, `/app/debate/${id}`);
  await page.getByRole('button', { name: 'Start debate' }).click();
};
const speak = async (page, ms) => {
  await page.getByRole('button', { name: 'Tap to speak' }).click();
  await expect(page.getByRole('button', { name: 'Tap to finish' })).toBeVisible();
  await page.waitForTimeout(ms);
};
const report = (page) => expect(page).toHaveURL(/\/app\/debate\/dbt_\w+\/report$/, { timeout: 20_000 });
/** Everything this page uploads, by its name in the storage. */
const uploadsOf = (page) => {
  const keys = [];
  page.on('request', (request) => {
    const { origin, pathname } = new URL(request.url());
    if (request.method() === 'PUT' && origin === STORAGE_ORIGIN)
      keys.push(decodeURIComponent(pathname).split('/').slice(2).join('/'));
  });
  return keys;
};

test('SOLO by voice in Hinglish: check, pause, crash, recover, correct, one report (Journey 2)', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, {
    language: 'hi-Latn',
    keep_audio: true,
    config: { length_minutes: 1 },
  });
  await start(page, id);

  await page.getByRole('button', { name: 'Turn on the microphone' }).click();
  await page.getByRole('button', { name: 'Record three seconds' }).click();
  await expect(page.getByText('Can you hear yourself?')).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Yes, go on' }).click();
  await expect(page.getByText(/s to prepare|Start when you are ready/).first()).toBeAttached();

  await speak(page, 2500);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('The microphone is off. Paused time does not count.')).toBeVisible();
  await expect(page.getByText('4 pauses left')).toHaveCount(0);
  await page.getByRole('button', { name: 'Go on' }).click();
  await expect(page.getByText('4 pauses left')).toBeVisible();
  await page.waitForTimeout(2200);

  // The page is gone in the middle of a sentence, and what was said is not.
  await page.reload();
  await expect(page.getByText('We saved your recording')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('button', { name: 'Tap to finish' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Tap to finish' }).click();

  await expect(page.getByRole('heading', { name: 'Listen first, or go on' })).toBeVisible();
  await page.getByRole('button', { name: 'Use this take' }).click();

  await expect(page.getByRole('heading', { name: 'Is this what you said?' })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('0% changed')).toBeVisible();
  const line = page.getByRole('textbox', { name: 'Line at 0:08' });
  await expect(line).toHaveValue(/^Jaise ki/);
  await line.fill((await line.inputValue()).replace('chhote', 'bade'));
  await expect(page.getByText(/^[1-9]% changed/)).toBeVisible();
  await page.getByRole('button', { name: 'Get my feedback' }).dblclick();

  await report(page);
  await expect(page.getByRole('heading', { name: 'Work on this next' })).toBeVisible();
  expect((await usageOf(person)).filter((purpose) => purpose === 'evaluation')).toHaveLength(1);
  // Every quote is something this person said, and leads to its place in the recording.
  const quote = page.getByRole('blockquote').first();
  await expect(quote).toBeVisible();
  await page
    .getByRole('link', { name: /Show the place/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/replay\?at=/);
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.getByText(/bade change/).first()).toBeVisible();
  // Nothing sticks out, also when words are placed after the end of the sound, as here.
  const wider = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(await wider()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
});

test('SOLO in writing with the keyboard only (Journey 3)', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a phone has no Tab key');
  test.slow();
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, { input_mode: 'text' });
  await open(page, `/app/debate/${id}`);
  const reach = async (locator) => {
    for (let press = 0; press < 40; press += 1) {
      if (await locator.evaluate((element) => element === document.activeElement).catch(() => false)) return;
      await page.keyboard.press('Tab');
    }
    throw new Error('Not reached with Tab');
  };
  await reach(page.getByRole('button', { name: 'Start debate' }));
  await page.keyboard.press('Enter');
  const field = page.getByRole('textbox', { name: 'Your argument' });
  await expect(field).toBeVisible();
  await reach(field);
  await page.keyboard.type(ARGUMENT);
  await expect(page.getByText(/^8\d words$/)).toBeVisible();
  // What was written survives a reload, as soon as the disk had a moment for it.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(field).toHaveValue(ARGUMENT);
  await reach(page.getByRole('button', { name: 'Get my feedback' }));
  await page.keyboard.press('Enter');
  await report(page);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await reach(page.getByRole('link', { name: 'Open the replay' }));
  await page.keyboard.press('Enter');
  await expect(page.getByText('There is no recording of this debate. Here is everything that was said.')).toBeVisible();
});

test('a second try is compared, honestly, and found in history (Journey 6)', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, { input_mode: 'text' });
  await start(page, id);
  await page.getByRole('textbox', { name: 'Your argument' }).fill(LONG_ARGUMENT);
  await page.getByRole('button', { name: 'Get my feedback' }).click();
  await report(page);
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(page).not.toHaveURL(new RegExp(id));
  await page.getByRole('button', { name: 'Start debate' }).click();
  await page.getByRole('textbox', { name: 'Your argument' }).fill(LONG_ARGUMENT);
  await page.getByRole('button', { name: 'Get my feedback' }).click();
  await report(page);
  await expect(page.getByRole('heading', { name: 'Compared with your last try' })).toBeVisible();
  await expect(page.getByText('About the same. A difference of 4 points or less means nothing.')).toBeVisible();
  await open(page, '/app/history?mode=solo');
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(2);
  await open(page, '/app/history?mode=duo');
  await expect(page.getByRole('heading', { name: 'Nothing matches these filters' })).toBeVisible();
});

test('without permission the recording is really gone, and the words stay (Journey 7)', async ({ page }) => {
  test.slow();
  await micIsKnown(page);
  const uploads = uploadsOf(page);
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, { keep_audio: false, config: { length_minutes: 1 } });
  await start(page, id);
  await speak(page, 1500);
  await page.getByRole('button', { name: 'Tap to finish' }).click();
  await page.getByRole('button', { name: 'Use this take' }).click();
  await expect(page.getByRole('heading', { name: 'Is this what you said?' })).toBeVisible({ timeout: 20_000 });
  expect(uploads).toHaveLength(1);
  await page.getByRole('button', { name: 'Get my feedback' }).click();
  await report(page);
  await expect.poll(() => isStored(uploads[0]), { timeout: 20_000 }).toBe(false);
  await open(page, `/app/debate/${id}/replay`);
  await expect(page.getByText('There is no recording of this debate. Here is everything that was said.')).toBeVisible();
  await expect(page.getByText(/fixed test transcript/)).toBeVisible();
});

test('kept recordings: shorter time, then all deleted (Journey 8)', async ({ page }) => {
  test.slow();
  await micIsKnown(page);
  const uploads = uploadsOf(page);
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, { keep_audio: true, config: { length_minutes: 1 } });
  await start(page, id);
  await speak(page, 1500);
  await page.getByRole('button', { name: 'Tap to finish' }).click();
  await page.getByRole('button', { name: 'Use this take' }).click();
  await page.getByRole('button', { name: 'Get my feedback' }).click({ timeout: 20_000 });
  await report(page);
  expect(await isStored(uploads[0])).toBe(true);
  await open(page, '/app/settings/privacy');
  await page.getByRole('switch', { name: /Keep/ }).check();
  await page.getByRole('combobox').first().selectOption({ index: 1 });
  await expect(page.getByText('Saved').first()).toBeVisible();
  await page.getByRole('button', { name: 'Delete all recordings' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete all recordings' }).click();
  await expect(page.getByText('Your recordings are being deleted', { exact: true })).toBeVisible();
  await expect.poll(() => isStored(uploads[0]), { timeout: 20_000 }).toBe(false);
});

test('a connection lost while sending comes back by itself, and nothing is sent twice (UPLOAD-02)', async ({
  page,
}) => {
  test.slow();
  await micIsKnown(page);
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, { config: { length_minutes: 1 } });
  await start(page, id);
  await speak(page, 1500);
  await page.getByRole('button', { name: 'Tap to finish' }).click();
  let lost = 0;
  await page.route(`${STORAGE_ORIGIN}/**`, async (route) => {
    if (route.request().method() !== 'PUT' || lost >= 2) return route.continue();
    lost += 1;
    return route.abort('connectionreset');
  });
  await page.getByRole('button', { name: 'Use this take' }).click();
  await expect(page.getByRole('heading', { name: 'Is this what you said?' })).toBeVisible({ timeout: 25_000 });
  expect(lost).toBe(2);
});

test('25 words: no score, an honest reason, and nobody was asked to judge (SCORE-08)', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, { input_mode: 'text' });
  await start(page, id);
  await page
    .getByRole('textbox', { name: 'Your argument' })
    .fill(
      'Phones should stay out of class because they take the attention that everybody needs to learn something new.',
    );
  await expect(page.getByText('Below 40 words there is no score.')).toBeVisible();
  await page.getByRole('button', { name: 'Get my feedback' }).click();
  await expect(page.getByText('That was too short to judge fairly')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(`/app/debate/${id}`);
  expect(await usageOf(person)).toEqual([]);
});

test('a report that was ready before the page could listen for it is opened all the same (EVENT-02)', async ({
  page,
}) => {
  const person = await signUp(page);
  const { id } = await practise(page, person);
  // The page asks a moment before the report is saved, and its live line opens a moment after.
  let looks = 0;
  await page.route(`${API}/debates/${id}`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    if ((looks += 1) === 1) Object.assign(json.data, { status: 'evaluating', score: null });
    await route.fulfill({ response, json });
  });
  await open(page, `/app/debate/${id}`);
  await report(page);
  expect(looks).toBeGreaterThan(1);
});

test('a microphone that says no: what to do, and writing instead (PRD 29.3)', async ({ page }) => {
  await micIsKnown(page);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('no', window.sessionStorage.getItem('problem') ?? 'NotAllowedError');
    };
  });
  const person = await signUp(page);
  const { id } = await makeDebate(page, person);
  await start(page, id);
  await page.getByRole('button', { name: 'Tap to speak' }).click();
  await expect(page.getByRole('heading', { name: "TARQ can't hear you yet" })).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible();
  for (const [name, title] of [
    ['NotFoundError', 'No microphone found'],
    ['NotReadableError', 'Another app is using your microphone'],
  ]) {
    await page.evaluate((problem) => window.sessionStorage.setItem('problem', problem), name);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Continue with text' }).click();
  await expect(page.getByRole('textbox', { name: 'Your argument' })).toBeVisible();
});

test('a stranger finds nothing, at any address of a debate (PRD 27)', async ({ page, browser }) => {
  test.slow();
  const other = await (await browser.newContext()).newPage();
  const owner = await signUp(other);
  const { id } = await makeDebate(other, owner, { input_mode: 'text' });
  await start(other, id);
  await other.getByRole('textbox', { name: 'Your argument' }).fill(ARGUMENT);
  await other.getByRole('button', { name: 'Get my feedback' }).click();
  await report(other);
  await other.context().close();

  const stranger = await signUp(page);
  const headers = { authorization: `Bearer ${stranger.token}` };
  for (const path of ['', '/room', '/turns', '/transcript', '/evaluation', '/recordings', '/events']) {
    const response = await page.request.get(`${API}/debates/${id}${path}`, { headers });
    expect(response.status(), path).toBe(404);
  }
  for (const path of ['', '/report', '/replay']) {
    await open(page, `/app/debate/${id}${path}`);
    await expect(page.getByText('It may have been deleted, or the link is wrong.')).toBeVisible();
  }
});
