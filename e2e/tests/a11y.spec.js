import AxeBuilder from '@axe-core/playwright';
import { AUTH_PATHS, PUBLIC_PATHS } from '../ports.mjs';
import { ADMIN_PATHS, addMissing, addSpeech, practise, signUp, signUpAdmin } from './people.js';
import { expect, open, test } from './test.js';

test.use({ allowedErrors: [[/404 \(Not Found\)/, /missing\.webm/, /Failed to load resource/], { option: true }] });

const settle = (page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        // The browser freezes what is in a section it skips, far off screen. Waiting for that would never end.
        .filter((animation) => animation.effect?.target?.checkVisibility({ contentVisibilityAuto: true }))
        .map((animation) => animation.finished.catch(() => {})),
    ),
  );
const check = async (page, name) => {
  await settle(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html.slice(0, 160)).join(' | ')}`),
    name,
  ).toEqual([]);
};

for (const path of [...PUBLIC_PATHS, ...AUTH_PATHS, '/nothing-here', '/dev/components', '/dev/skeleton']) {
  test(`${path} has no automatic accessibility findings`, async ({ page }) => {
    await open(page, path);
    await check(page, path);
  });
}

test('open dialogs have none either', async ({ page }) => {
  await open(page, '/dev/components');
  for (const [button, role] of [
    ['Open sheet', 'dialog'],
    ['Delete debate', 'alertdialog'],
  ]) {
    await page.getByRole('button', { name: button }).click();
    await expect(page.getByRole(role)).toBeVisible();
    await check(page, button);
    await page.keyboard.press('Escape');
    await expect(page.getByRole(role)).toBeHidden();
  }
});

const INSIDE = [
  '/app',
  '/app/onboarding',
  '/app/history',
  '/app/progress',
  '/app/daily',
  '/app/debate/new',
  '/app/debate/new?mode=duo',
  ...['account', 'security', 'debate', 'audio', 'notifications', 'privacy', 'accessibility'].map(
    (name) => `/app/settings/${name}`,
  ),
];
test('no screen behind the sign-in has findings', async ({ page }) => {
  test.slow();
  await signUp(page);
  for (const path of INSIDE) {
    await open(page, path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    await check(page, path);
  }
});

test('no admin screen has findings, and neither has the question for a reason', async ({ page }) => {
  test.slow();
  await signUpAdmin(page);
  for (const path of ADMIN_PATHS) {
    await open(page, path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
    await check(page, path);
  }
  await open(page, '/admin/switches');
  const voices = page.getByRole('switch', { name: 'Voices' });
  await voices.focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('dialog')).toBeVisible();
  await check(page, 'the reason');
  await page.keyboard.press('Escape');
  await expect(voices).toBeFocused();
});

test('the skip link is the first stop and moves focus to the content', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Needs a keyboard');
  await open(page, '/');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: /skip/i });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
});

test('every stop with the Tab key is visible and marked', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Needs a keyboard');
  test.slow();
  await open(page, '/');
  // Sheets in a closed folder are inert: they must not be stops.
  const total = await page
    .locator('a[href]:visible, button:visible, summary:visible')
    .evaluateAll((all) => all.filter((element) => !element.closest('[inert]')).length);
  let stops = 0;
  for (; stops < 80; stops += 1) {
    await page.keyboard.press('Tab');
    const stop = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const target = element.matches('input[type=radio]') ? (element.closest('label') ?? element) : element;
      const outlined = [element, target].some((item) => {
        const { outlineStyle, outlineWidth, boxShadow } = getComputedStyle(item);
        return (outlineStyle !== 'none' && parseFloat(outlineWidth) >= 2) || boxShadow !== 'none';
      });
      return { html: element.outerHTML.slice(0, 120), outlined };
    });
    if (!stop) break;
    expect(stop.outlined, `no focus mark: ${stop.html}`).toBe(true);
    // Scrolling there is smooth, so it may take a moment.
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const { top, bottom } = document.activeElement.getBoundingClientRect();
            return bottom > 0 && top < window.innerHeight;
          }),
        { message: `off screen: ${stop.html}` },
      )
      .toBe(true);
  }
  expect(stops).toBeGreaterThanOrEqual(total - 2);
});

test.describe('with reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });
  test('nothing moves (MOTION-02)', async ({ page }) => {
    for (const path of ['/', '/dev/components']) {
      await open(page, path);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const moving = await page.evaluate(() =>
        document
          .getAnimations()
          .filter(
            (animation) =>
              animation.playState === 'running' && Number(animation.effect?.getComputedTiming().duration) > 20,
          )
          .map((animation) => animation.effect?.target?.outerHTML.slice(0, 100)),
      );
      expect(moving, path).toEqual([]);
    }
    await open(page, '/');
    await expect(page.locator('[data-scene] canvas')).toHaveCount(0);
  });
});

test('languages are marked, so screen readers use the right voice', async ({ page }) => {
  await open(page, '/');
  expect(await page.locator('html').getAttribute('lang')).toBe('en');
  const unmarked = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode())
      if (
        /[\u0900-\u097f]/.test(walker.currentNode.data) &&
        walker.currentNode.parentElement.closest('[lang]')?.lang !== 'hi'
      )
        found.push(walker.currentNode.data);
    return found;
  });
  expect(unmarked).toEqual([]);
});

test('a report and its repair, before and after', async ({ page }) => {
  test.slow();
  const person = await signUp(page);
  const { id } = await practise(page, person);
  await open(page, `/app/debate/${id}/report`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  await check(page, 'report');
  await page.getByRole('link', { name: 'Repair an argument' }).click();
  await expect(page.getByLabel('Your argument, again')).toBeVisible();
  await check(page, 'writing');
  await page.getByRole('button', { name: 'Speak instead' }).click();
  await check(page, 'speaking');
  await page.getByRole('button', { name: 'Write instead' }).click();
  await page.getByLabel('Your argument, again').fill('It helps, because pupils sleep longer, as my school saw.');
  await page.getByRole('button', { name: 'Check it' }).click();
  await expect(page.getByRole('heading', { name: 'What changed' })).toBeVisible({ timeout: 20_000 });
  await check(page, 'result');
});

test('the speech tab', async ({ page }) => {
  const person = await signUp(page);
  await practise(page, person);
  await addSpeech(person);
  await open(page, '/app/progress');
  await page.getByRole('tab', { name: 'Speech' }).click();
  await expect(page.getByRole('heading', { name: 'Where the filler words are' })).toBeVisible();
  await check(page, 'speech');
});

test('the argument map, in both shapes', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await practise(page, person);
  await addMissing(person);
  await open(page, `/app/debate/${id}/map`);
  for (const view of ['Map', 'Outline']) {
    await page.getByText(view, { exact: true }).click();
    await expect(page.getByText('AI-added', { exact: true }).first()).toBeVisible();
    await check(page, view);
  }
});
