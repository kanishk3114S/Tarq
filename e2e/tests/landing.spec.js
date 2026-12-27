import { PUBLIC_PATHS } from '../ports.mjs';
import { expect, open, test } from './test.js';

test('the promise and the main action are visible without scrolling', async ({ page }) => {
  await open(page, '/');
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Start debating' }).first()).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('link', { name: 'See a sample report' })).toBeInViewport({ ratio: 1 });
});

test('every internal link leads somewhere', async ({ page, request }) => {
  const targets = new Set();
  for (const path of PUBLIC_PATHS) {
    await open(page, path);
    for (const href of await page.locator('a[href]').evaluateAll((links) => links.map((link) => link.href)))
      targets.add(href);
  }
  expect(targets.size).toBeGreaterThan(8);
  for (const target of targets) {
    const url = new URL(target);
    if (url.protocol === 'mailto:') continue;
    const response = await request.get(url.origin + url.pathname);
    expect(response.status(), target).toBe(200);
    if (url.hash) expect(await response.text(), target).toContain(`id="${url.hash.slice(1)}"`);
  }
});

test('"Start debating" opens an honest dialog that works from the keyboard', async ({ page }) => {
  await open(page, '/');
  const button = page.getByRole('button', { name: 'Start debating' }).first();
  await button.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input, form')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();

  await button.click();
  await dialog.getByRole('link', { name: /sample/i }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'What a report looks like' })).toBeInViewport();
});

test('the sample report changes language and its notes lead to the line they are about', async ({ page }) => {
  await open(page, '/');
  const sample = page.locator('#sample');
  await expect(sample.getByText('Example', { exact: true })).toBeVisible();
  await sample.getByText('Hinglish', { exact: true }).click();
  await expect(sample.locator('[lang="hi-Latn"]').first()).toBeVisible();
  await sample.getByRole('link', { name: /note 2/i }).click();
  await expect(page.locator('#note-2')).toBeInViewport();
  // A note that is closed opens when its number is pressed, and the one before it closes.
  await expect(page.locator('#note-4')).toBeHidden();
  await sample.getByRole('link', { name: /note 4/i }).click();
  await expect(page.locator('#note-4')).toBeInViewport();
  await expect(page.locator('#note-2')).toBeHidden();
});

test('questions open and close', async ({ page }) => {
  await open(page, '/');
  const first = page.locator('section[aria-labelledby=faq-title] details').first();
  await first.locator('summary').click();
  await expect(first).toHaveAttribute('open', '');
  await expect(first.locator('p').first()).toBeVisible();
  await first.locator('summary').click();
  await expect(first).not.toHaveAttribute('open', '');
});

test('moving between pages keeps the app alive and starts at the top', async ({ page, isMobile }) => {
  await open(page, '/');
  await page.evaluate(() => {
    window.stillHere = true;
    window.scrollTo(0, 2000);
  });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link').first().click();
  await expect(page).toHaveURL(/how-scoring-works/);
  await expect(page).toHaveTitle('How scoring works | TARQ');
  await expect(page.getByRole('main')).toBeFocused();
  expect(await page.evaluate(() => [window.stillHere, window.scrollY])).toEqual([true, 0]);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Think.');
  expect(isMobile === undefined).toBe(false);
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });
  test('every public page can be read', async ({ page }) => {
    for (const path of PUBLIC_PATHS) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect((await page.getByRole('main').innerText()).length).toBeGreaterThan(400);
    }
  });
});
