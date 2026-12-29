import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { giveVoice, makeDebate, signUp } from './people.js';
import { expect, open, test } from './test.js';

// Pictures of the rooms, the report and the replay for the phase reports, like shots.spec.js.
const folder = fileURLToPath(new URL(`../../docs/phase-reports/screenshots/${process.env.SHOTS}/`, import.meta.url));
const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 360, height: 780 } };

test.use({ reducedMotion: 'reduce', allowedErrors: [[/Failed to load resource/], { option: true }] });
test.beforeAll(() => mkdirSync(folder, { recursive: true }));
test.beforeEach(async ({ page }) => {
  test.slow();
  await page.addInitScript(() => window.localStorage.setItem('tarq-mic-checked', 'yes'));
});

const WORDS = [
  'Schools should start later in the morning because teenagers fall asleep later than adults do.',
  'For example, in my own class the first lesson is the one where nobody answers and half of us are still half asleep.',
  'Some people say that parents must go to work early, but older students can travel alone, so that cost is small.',
  'In the end a later start costs little and gives every student one more hour in which they can really learn.',
  'A rule like this also has to be fair, and it is, because it helps those who live far away the most.',
].join(' ');

/** What the screen shows, not the whole page: a room is as tall as the screen. `long` takes the whole page. */
const take = async (page, name, { long = false } = {}) => {
  for (const [size, viewport] of Object.entries(sizes)) {
    await page.setViewportSize(viewport);
    await page.evaluate(() => document.fonts.ready);
    if (long) await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${folder}${name}-${size}.png`, fullPage: long });
  }
  await page.setViewportSize(sizes.desktop);
};
const start = async (page, id) => {
  await open(page, `/app/debate/${id}`);
  await page.getByRole('button', { name: 'Start debate' }).click();
};
const report = (page) => expect(page).toHaveURL(/\/report$/, { timeout: 25_000 });

test('solo by voice', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, {
    language: 'hi-Latn',
    keep_audio: true,
    config: { length_minutes: 1 },
  });
  await start(page, id);
  await expect(page.getByRole('button', { name: 'Tap to speak' })).toBeVisible();
  await take(page, 'solo-prepare');
  await page.getByRole('button', { name: 'Tap to speak' }).click();
  await expect(page.getByRole('button', { name: 'Tap to finish' })).toBeVisible();
  await page.waitForTimeout(2000);
  await take(page, 'solo-recording');
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText('The microphone is off. Paused time does not count.')).toBeVisible();
  await take(page, 'solo-paused');
  await page.getByRole('button', { name: 'Go on' }).click();
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(page.getByText('We saved your recording')).toBeVisible();
  await take(page, 'solo-crash-recovery');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Tap to finish' }).click();
  await expect(page.getByRole('button', { name: 'Use this take' })).toBeVisible();
  await take(page, 'solo-listen-again');
  await page.getByRole('button', { name: 'Use this take' }).click();
  await expect(page.getByRole('button', { name: 'Get my feedback' })).toBeVisible({ timeout: 20_000 });
  await take(page, 'solo-transcript-check', { long: true });
  const line = page.getByRole('textbox', { name: 'Line at 0:08' });
  const heard = await line.inputValue();
  await line.fill('Ek bilkul nayi line, jo recording mein kahin nahi thi aur ab poore argument ko badal deti hai.');
  await expect(page.getByText(/This is now more of a rewrite/)).toBeVisible();
  await take(page, 'solo-transcript-rewritten', { long: true });
  await line.fill(heard);
  await page.getByRole('button', { name: 'Get my feedback' }).click();
  await report(page);
  await expect(page.getByRole('heading', { name: 'Your report' })).toBeVisible();
  await take(page, 'solo-report-voice', { long: true });
  await page.getByRole('link', { name: 'Open the replay' }).click();
  await expect(page).toHaveURL(/\/replay/);
  await page.waitForTimeout(800);
  await take(page, 'solo-replay', { long: true });
});

test('solo in writing, compared with the time before', async ({ page }) => {
  const person = await signUp(page);
  for (const round of [1, 2]) {
    const { id } = await makeDebate(page, person, { input_mode: 'text' });
    await start(page, id);
    await page.getByRole('textbox', { name: 'Your argument' }).fill(WORDS);
    if (round === 1) {
      await take(page, 'solo-writing');
      // The stand-in is done at once. The page hears nothing after "evaluating" until the pictures are taken.
      let held = false;
      const hold = (data) => {
        held = data.debate.status !== 'active';
        if (held) Object.assign(data.debate, { status: 'evaluating' });
      };
      await page.route('**/debates/*/room', async (route) => {
        if (held) return;
        const response = await route.fetch();
        const json = await response.json();
        hold(json.data);
        await route.fulfill({ response, json });
      });
      await page.route('**/debates/*/events', async (route) => {
        if (held) return;
        const response = await route.fetch({
          url: route
            .request()
            .url()
            .replace(/events$/, 'room'),
        });
        const { data } = await response.json();
        hold(data);
        const body = `event: state\ndata: ${JSON.stringify(data)}\n\n`;
        await route.fulfill({ headers: response.headers(), contentType: 'text/event-stream', body });
      });
      await page.reload();
    }
    await page.getByRole('button', { name: 'Get my feedback' }).click();
    if (round === 1) {
      await expect(page.getByRole('heading', { name: 'Working on your report' })).toBeVisible();
      await take(page, 'solo-evaluating');
      await page.unrouteAll({ behavior: 'ignoreErrors' });
      await page.reload();
    }
    await report(page);
    await expect(page.getByRole('heading', { name: 'Your report' })).toBeVisible();
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  }
  await take(page, 'solo-report-compared', { long: true });
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: `${folder}report-print.png`, fullPage: true });
  await page.emulateMedia({ media: 'screen' });
  await open(page, '/app/progress');
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  await take(page, 'progress-real', { long: true });
});

test('duo', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, {
    mode: 'duo',
    difficulty: 'intermediate',
    config: { rounds: 3, personality: 'challenging', voice: null, speed: 1 },
  });
  await giveVoice(person);
  await start(page, id);
  await expect(page.getByText(/stand-in opponent/).first()).toBeVisible({ timeout: 20_000 });
  await take(page, 'duo-opponent-speaks');
  const stop = page.getByRole('button', { name: 'Stop and answer' });
  if (await stop.isVisible()) await stop.click();
  await page.getByRole('button', { name: 'Hold to speak' }).hover();
  await page.mouse.down();
  await expect(page.getByRole('button', { name: 'Let go to finish' })).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${folder}duo-you-speak-desktop.png` });
  await page.mouse.up();
  await expect(page.getByText('Round 2 of 3').first()).toBeVisible({ timeout: 20_000 });
  if (await stop.isVisible()) await stop.click();
  await page.getByRole('button', { name: 'Write instead' }).click();
  const field = page.getByRole('textbox', { name: 'Your answer' });
  const send = async (text) => {
    await expect(field).toBeEnabled();
    await field.fill(text);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
  };
  await send(`${WORDS.slice(0, 200)} slowthinker voicefail`);
  await expect(page.getByText('Taking longer than usual')).toBeVisible({ timeout: 11_000 });
  await take(page, 'duo-thinking');
  await expect(page.getByText('Round 3 of 3').first()).toBeVisible({ timeout: 20_000 });
  await take(page, 'duo-voice-missing');
  await page.setViewportSize(sizes.phone);
  await page.getByRole('button', { name: /What was said/ }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${folder}duo-transcript-sheet-phone.png` });
  await page.keyboard.press('Escape');
  await page.setViewportSize(sizes.desktop);
  await send(WORDS.slice(200, 420));
  await expect(page.getByRole('heading', { name: 'The last word is yours' })).toBeVisible({ timeout: 20_000 });
  await take(page, 'duo-closing');
  await send(WORDS.slice(0, 300));
  await report(page);
  await expect(page.getByRole('heading', { name: 'Turn by turn' })).toBeVisible();
  await take(page, 'duo-report', { long: true });
});

test('duo in trouble, and paused', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, {
    mode: 'duo',
    input_mode: 'text',
    config: { rounds: 3, personality: 'friendly', voice: null, speed: 1 },
  });
  // A browser without any voice, and TARQ has none of its own yet (FAIL-02).
  await page.addInitScript(() => delete Window.prototype.speechSynthesis && delete window.speechSynthesis);
  await start(page, id);
  const field = page.getByRole('textbox', { name: 'Your answer' });
  await expect(field).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByText(/Voices are not available right now/)).toBeVisible();
  await take(page, 'duo-no-voice');
  await field.fill('A later start helps because teenagers sleep later. lostthread');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your opponent lost the thread' })).toBeVisible({ timeout: 25_000 });
  await take(page, 'duo-lost');
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave and pause' }).click();
  await page.getByRole('link', { name: 'Open debate' }).click();
  await expect(page.getByText('Nothing is lost. Go on when you are ready.')).toBeVisible();
  await take(page, 'duo-paused');
});

test('group', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, {
    mode: 'group',
    difficulty: 'intermediate',
    input_mode: 'text',
    config: { rounds: 3, agent_voice: false },
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const mine = () => expect(button('Pass')).toBeVisible({ timeout: 25_000 });
  const say = async (text) => {
    await mine();
    await page.getByRole('textbox', { name: 'Your contribution' }).fill(text);
    await button('Send').click();
  };
  await start(page, id);
  await mine();
  await take(page, 'group-your-turn');
  await say(`${WORDS.slice(0, 94)} slowthinker`);
  await expect(page.getByText(/^(Axiom|Basalt) is writing$/)).toBeVisible();
  await button('Raise hand').click();
  await expect(button('Lower hand')).toBeVisible();
  await take(page, 'group-hand-raised');
  await mine();
  await button('Ask Basalt').click();
  await page
    .getByRole('button', { name: /^Quote / })
    .first()
    .click();
  await page.getByRole('textbox', { name: 'Your contribution' }).fill(WORDS.slice(96, 220));
  await take(page, 'group-answering');
  await page.setViewportSize(sizes.phone);
  await page.getByRole('button', { name: /What was said/ }).click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${folder}group-transcript-sheet-phone.png` });
  await page.keyboard.press('Escape');
  await page.setViewportSize(sizes.desktop);
  await button('Speak instead').click();
  await button('Hold to speak').hover();
  await page.mouse.down();
  await expect(button('Let go to finish')).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${folder}group-you-speak-desktop.png` });
  await page.mouse.up();
  await expect(page.getByRole('heading', { name: 'Is this what you said?' })).toBeVisible({ timeout: 20_000 });
  await button('Wait').click();
  await take(page, 'group-confirm-heard');
  await page.getByRole('region', { name: 'Is this what you said?' }).getByRole('button', { name: 'Send' }).click();
  await mine();
  await button('Write instead').click();
  await say(`${WORDS.slice(220, 330)} lostthread`);
  await expect(page.getByRole('heading', { name: /lost the thread/ })).toBeVisible({ timeout: 25_000 });
  await take(page, 'group-lost');
  await button('I go next').click();
  await say(WORDS.slice(220, 330));
  const summary = page.getByRole('heading', { name: 'Sum up the discussion' });
  await expect(async () => {
    if (await button('Pass').isVisible()) await button('Pass').click();
    await expect(summary).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await take(page, 'group-summary');
  await page.getByRole('textbox', { name: 'Your summary' }).fill(WORDS.slice(326, 428));
  await button('Send').click();
  await report(page);
  await expect(page.getByRole('heading', { name: 'How the discussion moved because of you' })).toBeVisible();
  await take(page, 'group-report', { long: true });
});

test('group with too little to judge', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, {
    mode: 'group',
    user_position: 'explore',
    input_mode: 'text',
    config: { rounds: 3, agent_voice: false },
  });
  await start(page, id);
  const field = page.getByRole('textbox', { name: 'Your contribution' });
  await expect(page.getByRole('button', { name: 'Pass', exact: true })).toBeVisible({ timeout: 25_000 });
  await field.fill(WORDS.slice(0, 94));
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pass', exact: true })).toBeVisible({ timeout: 25_000 });
  await take(page, 'group-explore');
  await page.getByRole('button', { name: 'End debate' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'End debate' }).click();
  await expect(page.getByRole('heading', { name: 'What the discussion covered' })).toBeVisible({ timeout: 20_000 });
  await take(page, 'group-too-little', { long: true });
});
