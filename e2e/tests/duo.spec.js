import { forgetMemory, giveVoice, makeDebate, signUp, usageOf } from './people.js';
import { expect, open, test } from './test.js';

// Refused requests are part of these journeys, and browsers print every one of them.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });

const POINTS = [
  'A later start helps because teenagers sleep later, and a rested class learns more in less time.',
  'Parents can plan around it, since most older students already travel to school without them.',
  'You ask what would have to be true. Schools that tried it would have to see worse results, and they did not.',
  'Even if buses cost more, one more hour of sleep is worth more to a student than a cheaper bus.',
];
const setup = async (page, changes = {}) => {
  const person = await signUp(page);
  const { config, ...rest } = changes;
  const made = await makeDebate(page, person, {
    mode: 'duo',
    difficulty: 'intermediate',
    input_mode: 'text',
    config: { rounds: 3, personality: 'challenging', voice: null, speed: 1, ...config },
    ...rest,
  });
  return { person, id: made.id };
};
const start = async (page, id) => {
  await open(page, `/app/debate/${id}`);
  await page.getByRole('button', { name: 'Start debate' }).click();
};
const field = (page) => page.getByRole('textbox', { name: 'Your answer' });
const answer = async (page, text) => {
  await expect(field(page)).toBeEnabled({ timeout: 20_000 });
  await field(page).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
};
const replied = (page, round) =>
  expect(page.getByText(round, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
const report = (page) => expect(page).toHaveURL(/\/app\/debate\/dbt_\w+\/report$/, { timeout: 25_000 });

test('DUO from the opening to the report: five rounds, a lost connection, a reload, a last word (Journey 4)', async ({
  page,
  context,
}) => {
  test.slow();
  const { person, id } = await setup(page, { config: { rounds: 5 } });
  await start(page, id);
  // Round 0: the opponent opens, and says what it is.
  await expect(page.getByText(/stand-in opponent/).first()).toBeVisible({ timeout: 20_000 });

  await answer(page, POINTS[0]);
  await replied(page, 'Round 2 of 5');
  await expect(page.getByText(/You said: A later start helps/).first()).toBeVisible();

  // A reload while the opponent thinks: the answer is there afterwards, once.
  await answer(page, `${POINTS[1]} slowthinker`);
  await expect(page.getByText('Thinking').first()).toBeVisible();
  await expect(page.getByText('Taking longer than usual').first()).toBeVisible({ timeout: 11_000 });
  await page.reload();
  await replied(page, 'Round 3 of 5');

  // The line drops while the answer comes. It is caught up without a reload.
  await answer(page, POINTS[2]);
  await context.setOffline(true);
  await page.waitForTimeout(1500);
  await context.setOffline(false);
  await replied(page, 'Round 4 of 5');

  // The opponent's own memory is gone. It goes on, because the server knows everything that was said (CKPT-03).
  expect((await forgetMemory(person)).deleted).toBeGreaterThan(0);
  await answer(page, POINTS[3]);
  await replied(page, 'Round 5 of 5');
  await answer(page, POINTS[0].replace('because', 'since'));

  // The last word belongs to the person, and nobody answers it.
  await expect(page.getByRole('heading', { name: 'The last word is yours' })).toBeVisible({ timeout: 20_000 });
  await answer(
    page,
    'So a later start costs little, helps those who sleep late, and nothing you said shows the opposite.',
  );
  await report(page);
  await expect(page.getByRole('heading', { name: 'Turn by turn' })).toBeVisible();
  // One answer for each turn, and one opening. Reloading and losing the line cost nothing.
  const purposes = await usageOf(person);
  expect(purposes.filter((purpose) => purpose === 'opponent')).toHaveLength(6);
  expect(purposes.filter((purpose) => purpose === 'evaluation')).toHaveLength(1);
});

test('DUO by voice: a sentence without sound is passed over, and the debate goes on (TTS-05, FAIL-02)', async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(() => window.localStorage.setItem('tarq-mic-checked', 'yes'));
  const { person, id } = await setup(page, { input_mode: 'voice' });
  await giveVoice(person);
  await start(page, id);
  // The opening is spoken, so the microphone is off until it ends or is stopped (DUO-08).
  await expect(page.getByText(/stand-in opponent/).first()).toBeVisible({ timeout: 20_000 });
  const stop = page.getByRole('button', { name: 'Stop and answer' });
  await stop
    .or(page.getByRole('button', { name: 'Play the answer' }))
    .first()
    .click({ timeout: 15_000 });
  // In a live talk the button is held, like a radio. Letting go sends it.
  const mic = page.getByRole('button', { name: 'Hold to speak' });
  if (await stop.isVisible()) await stop.click();
  await expect(mic).toBeVisible();
  await mic.hover();
  await page.mouse.down();
  await expect(page.getByRole('button', { name: 'Let go to finish' })).toBeVisible();
  await page.waitForTimeout(1800);
  await page.mouse.up();
  await replied(page, 'Round 2 of 3');
  // From speaking to writing in the middle, with a sentence that gets no voice.
  if (await stop.isVisible()) await stop.click();
  await page.getByRole('button', { name: 'Write instead' }).click();
  await answer(
    page,
    'voicefail is a word the stand-in voice cannot say, but rested students still learn more than tired ones.',
  );
  await replied(page, 'Round 3 of 3');
  await expect(page.getByText(/You said: voicefail/).first()).toBeVisible();
});

test('a quick tap starts speaking and another sends it, long before the time is up (ROOM-03)', async ({ page }) => {
  test.slow();
  await page.addInitScript(() => window.localStorage.setItem('tarq-mic-checked', 'yes'));
  const { id } = await setup(page, { input_mode: 'voice' });
  await start(page, id);
  await expect(page.getByText(/stand-in opponent/).first()).toBeVisible({ timeout: 20_000 });
  // The button says hold, and somebody clicks it all the same.
  await page.getByRole('button', { name: 'Hold to speak' }).click();
  const send = page.getByRole('button', { name: 'Tap to send' });
  await expect(send).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(send).toBeVisible();
  await send.click();
  await replied(page, 'Round 2 of 3');
});

test('DUO is heard without a voice service: the device reads each answer, and the microphone waits (DUO-09, DUO-13)', async ({
  page,
}) => {
  test.slow();
  // A device with one voice, that writes down what it says. Every sentence takes a moment.
  await page.addInitScript(() => {
    window.localStorage.setItem('tarq-mic-checked', 'yes');
    window.spoken = [];
    let timer;
    const synthesis = {
      speaking: false,
      pending: false,
      getVoices: () => [{ name: 'Test voice', lang: 'en-IN', localService: true }],
      addEventListener() {},
      removeEventListener() {},
      speak(words) {
        if (words.text) window.spoken.push(words.text);
        synthesis.speaking = true;
        setTimeout(() => words.onstart?.(), 0);
        timer = setTimeout(
          () => {
            synthesis.speaking = false;
            words.onend?.();
          },
          words.text ? 1200 : 0,
        );
      },
      cancel() {
        clearTimeout(timer);
        synthesis.speaking = false;
      },
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synthesis });
    window.SpeechSynthesisUtterance = class {
      constructor(text) {
        this.text = text;
      }
    };
  });
  const spoken = () => page.evaluate(() => window.spoken.join(' '));
  const { id } = await setup(page, { input_mode: 'voice' });
  // A slow line: the opening is complete before the room has its first look. It is heard all the same.
  await page.route(/\/debates\/[^/]+\/(room|events)$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await start(page, id);

  // Nobody switched anything on. The opening is heard, and the microphone cannot hear it.
  const stop = page.getByRole('button', { name: 'Stop and answer' });
  await expect(stop).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('switch', { name: 'Read aloud' })).toBeChecked();
  await expect(page.getByText('With the voice of this device')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Hold to speak' })).toHaveCount(0);
  await expect.poll(spoken).toMatch(/stand-in opponent/);

  // It ends by itself, and then it is the person's turn. The next answer is heard as well.
  const mic = page.getByRole('button', { name: 'Hold to speak' });
  await expect(mic).toBeVisible({ timeout: 20_000 });
  await mic.hover();
  await page.mouse.down();
  await expect(page.getByRole('button', { name: 'Let go to finish' })).toBeVisible();
  await page.waitForTimeout(1800);
  await page.mouse.up();
  await expect.poll(spoken, { timeout: 25_000 }).toMatch(/You said/);
  await stop.click();
  await expect(mic).toBeVisible();

  // Switched off, the next one is only there to read.
  await page.getByRole('switch', { name: 'Read aloud' }).click();
  await replied(page, 'Round 2 of 3');
  const before = await spoken();
  await page.getByRole('button', { name: 'Write instead' }).click();
  await answer(page, POINTS[1]);
  await replied(page, 'Round 3 of 3');
  await expect(page.getByText(/You said: Parents can plan/).first()).toBeVisible();
  expect(await spoken()).toBe(before);
});

test('an answer that never came: again, in other words, or the end (DUO-17)', async ({ page }) => {
  test.slow();
  const { id } = await setup(page);
  await start(page, id);
  await answer(page, `${POINTS[0]} lostthread`);
  await expect(page.getByRole('heading', { name: 'Your opponent lost the thread' })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText(/What you said is safe/)).toBeVisible();
  await page.getByRole('button', { name: 'Answer in other words' }).click();
  await answer(page, POINTS[1]);
  await replied(page, 'Round 2 of 3');
});

test('two answers beside the point: an offer, not a punishment (DUO-06)', async ({ page }) => {
  test.slow();
  const { id } = await setup(page, { config: { rounds: 5 } });
  await start(page, id);
  await answer(page, 'The weather is so warm and sunny, I walked along the river in this weather.');
  await expect(page.getByText(/did not catch a clear point/).first()).toBeVisible({ timeout: 20_000 });
  await answer(page, 'Tomorrow the weather stays sunny, so I walk along the river again.');
  await expect(page.getByRole('heading', { name: 'Is this going the wrong way?' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Make it easier' }).click();
  await expect(page.getByRole('heading', { name: 'Is this going the wrong way?' })).toHaveCount(0);
  await expect(field(page)).toBeEnabled();
});

test('leaving pauses, coming back goes on, and ending asks first (LIFE-03, ROOM-04)', async ({ page }) => {
  const { id } = await setup(page);
  await start(page, id);
  await expect(page.getByText(/stand-in opponent/).first()).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave and pause' }).click();
  await expect(page).toHaveURL('/app');
  await page.getByRole('link', { name: 'Open debate' }).click();
  await expect(page.getByText('Nothing is lost. Go on when you are ready.')).toBeVisible();
  await page.getByRole('button', { name: 'Go on' }).click();
  await answer(page, POINTS[0]);
  await replied(page, 'Round 2 of 3');
  await page.getByRole('button', { name: 'Close the debate' }).click();
  // The last word is offered first. Closing was no accident only when the person says so.
  await expect(page.getByRole('heading', { name: 'The last word is yours' })).toBeVisible();
  await page.getByRole('button', { name: 'Keep debating' }).click();
  await expect(page.getByText('Round 2 of 3')).toBeVisible();
  await page.getByRole('button', { name: 'Close the debate' }).click();
  await page.getByRole('button', { name: 'Skip and get my report' }).click();
  await expect(page.getByText('That was too short to judge fairly')).toBeVisible({ timeout: 20_000 });
});
