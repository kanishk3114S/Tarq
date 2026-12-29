import { giveVoice, makeDebate, signUp } from './people.js';
import { expect, open, test } from './test.js';

// PRD 54.2: how long our own part takes between "I stopped talking" and the first sound of the answer. The stand-in
// models answer at once, so what is left is upload, queue, checks, delivery and play. Run it alone:
// `LATENCY=1 npx playwright test --project=latency`.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
const TURNS = 8;
const OURS_MS = 500 + 250 + 200;

test('from the last word to the first sound', async ({ page }) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    window.localStorage.setItem('tarq-mic-checked', 'yes');
    window.marks = {};
    const mark = (name) => (window.marks[name] ??= performance.now());
    document.addEventListener('pointerup', () => (window.marks = { stop: performance.now() }), true);
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function marked() {
      // Unlocking the sound plays silence. Only an answer comes from the storage.
      if (/^https?:/.test(this.src)) this.addEventListener('playing', () => mark('sound'), { once: true });
      return play.call(this);
    };
    const look = () => {
      const stage = document.body.innerText;
      if (stage.includes('Listening back')) mark('uploaded');
      if (stage.includes('Thinking')) mark('heard');
      if (document.querySelector('.answer[aria-busy=true]')?.textContent) mark('words');
      requestAnimationFrame(look);
    };
    document.addEventListener('DOMContentLoaded', look);
  });
  const person = await signUp(page);
  const { id } = await makeDebate(page, person, {
    mode: 'duo',
    config: { rounds: TURNS, personality: 'challenging', voice: null, speed: 1 },
  });
  await giveVoice(person);
  await open(page, `/app/debate/${id}`);
  await page.getByRole('button', { name: 'Start debate' }).click();
  const stop = page.getByRole('button', { name: 'Stop and answer' });
  const mic = page.getByRole('button', { name: 'Hold to speak' });
  const sound = [];
  for (let turn = 0; turn < TURNS; turn += 1) {
    await expect(stop.or(mic).first()).toBeVisible({ timeout: 15_000 });
    if (await stop.isVisible()) await stop.click();
    await mic.hover();
    await page.mouse.down();
    await expect(page.getByRole('button', { name: 'Let go to finish' })).toBeVisible();
    await page.waitForTimeout(1200);
    await page.mouse.up();
    await page.waitForFunction(() => window.marks.stop && window.marks.sound, null, { timeout: 15_000 });
    const marks = await page.evaluate(() => window.marks);
    sound.push(Math.round(marks.sound - marks.stop));
  }
  sound.sort((a, b) => a - b);
  const [p50, worst] = [sound[Math.floor(sound.length / 2)], sound.at(-1)];
  console.log(`last word to first sound, ${sound.length} turns, stand-in models: p50 ${p50} ms, slowest ${worst} ms`);
  console.log(sound.join(' '));
  expect(p50).toBeLessThanOrEqual(OURS_MS);
});
