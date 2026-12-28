import { expect, open, test } from './test.js';

const folder = (page, name) => page.locator('.folder', { has: page.getByRole('button', { name, exact: false }) });

test('a folder opens, shuffles its sheets and closes from the keyboard', async ({ page }) => {
  await open(page, '/');
  const front = page.getByRole('button', { name: /^SOLO/ });
  const sheets = folder(page, /^SOLO/).locator('.folder-sheet');
  await front.focus();
  await expect(front).toHaveAttribute('aria-expanded', 'false');

  // Closed: Tab passes the sheets by.
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement.classList.contains('folder-sheet'))).toBe(false);
  await front.focus();
  await page.keyboard.press('Enter');
  await expect(front).toHaveAttribute('aria-expanded', 'true');

  // Open: every sheet can be reached, and choosing one brings it to the front.
  await sheets.nth(2).focus();
  await expect(sheets.nth(2)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(sheets.nth(2)).toHaveAttribute('aria-pressed', 'true');
  await expect(sheets.nth(0)).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('Escape');
  await expect(front).toHaveAttribute('aria-expanded', 'false');
  await expect(front).toBeFocused();
});

test('the text on the front sheet of an open folder is not covered', async ({ page }) => {
  await open(page, '/');
  for (const name of [/^SOLO/, /^DUO/, /^GROUP/]) {
    const front = page.getByRole('button', { name });
    await front.scrollIntoViewIfNeeded();
    await front.click();
    const sheet = folder(page, name).locator('.folder-sheet').first();
    await expect(front).toHaveAttribute('aria-expanded', 'true');
    // Until the folder rests, however long this computer needs for it.
    await folder(page, name).evaluate((element) =>
      Promise.allSettled(element.getAnimations({ subtree: true }).map(({ finished }) => finished)),
    );
    // The lowest line of words has to be the topmost thing at its own place.
    const covering = await sheet.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element.lastElementChild);
      const boxes = Array.from(range.getClientRects());
      const { left, bottom } = boxes.at(-1);
      const top = document.elementFromPoint(left + 8, bottom - 4);
      return top?.closest('.folder-sheet') === element
        ? 'nothing'
        : `${top?.outerHTML.slice(0, 200)} at ${Math.round(bottom)} of ${window.innerHeight}`;
    });
    expect(covering, String(name)).toBe('nothing');
  }
});

test('the growth chart can be read with the arrow keys', async ({ page }) => {
  await open(page, '/');
  const chart = page.getByRole('slider', { name: 'Look at one debate' });
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext', 'Debate 1: 30. The first one here');
  await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuetext', 'Debate 2: 28. About the same as the one before');
  await page.keyboard.press('End');
  await expect(chart).toHaveAttribute('aria-valuetext', /^Debate 10: 50/);
});

test('languages, audio and skills cards answer honestly', async ({ page }) => {
  await open(page, '/');
  const languages = page.getByRole('group', { name: 'Language of the question' });
  await languages.getByText('Hindi', { exact: true }).click();
  await expect(languages.getByRole('radio', { name: 'Hindi' })).toBeChecked();
  await expect(page.locator('article p[lang="hi"]')).toBeVisible();

  const audio = page.getByRole('switch', { name: 'Keep my audio' });
  await expect(audio).not.toBeChecked();
  await audio.click();
  await expect(page.getByText(/Kept for 30 days/)).toBeVisible();
  await expect(page.getByText('Needs 2 more debates')).toBeVisible();
});

test('scrolling through leaves everything visible and every score at its real number', async ({ page }) => {
  await open(page, '/');
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 300) {
      window.scrollTo(0, y);
      await new Promise((resolve) => setTimeout(resolve, 60));
    }
  });
  // Back at every section: whatever was still on its way there finishes, and nothing stays faint.
  for (const section of await page.locator('main section').all()) {
    await section.evaluate((element) => element.scrollIntoView({ behavior: 'instant' }));
    // Both at the same moment: an entrance may still start right after a look that found nothing moving.
    await expect
      .poll(
        () =>
          section.evaluate((element) => ({
            moving: element.getAnimations({ subtree: true }).filter(({ playState }) => playState === 'running').length,
            faint: Array.from(element.querySelectorAll('li, article, [data-tile]'))
              .filter((item) => getComputedStyle(item).opacity !== '1')
              .map((item) => item.outerHTML.slice(0, 100)),
          })),
        { timeout: 10_000 },
      )
      .toEqual({ moving: 0, faint: [] });
  }
  const dials = await page.getByRole('img', { name: /43/ }).all();
  expect(dials.length).toBe(2);
  for (const dial of dials) await expect(dial).toContainText('43');
});

test('surfaces follow a mouse, and nothing follows a finger or someone who asked for less motion', async ({
  page,
  isMobile,
}) => {
  await open(page, '/');
  const button = page.getByRole('link', { name: 'Start debating' }).first();
  await button.hover();
  if (isMobile) {
    await expect(page.locator('[data-lit]')).toHaveCount(0);
    return;
  }
  await expect(button).toHaveAttribute('data-lit', '');
  await page.mouse.move(2, 300);
  await expect(button).not.toHaveAttribute('data-lit', '');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await button.hover();
  await page.waitForTimeout(100);
  await expect(page.locator('[data-lit]')).toHaveCount(0);
});
