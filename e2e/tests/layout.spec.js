import { AUTH_PATHS, PUBLIC_PATHS } from '../ports.mjs';
import { ADMIN_PATHS, signUp, signUpAdmin } from './people.js';
import { expect, open, test } from './test.js';

const pages = [...PUBLIC_PATHS, ...AUTH_PATHS, '/nothing-here', '/dev/components', '/dev/skeleton'];
test.use({ allowedErrors: [[/404 \(Not Found\)/, /missing\.webm/, /Failed to load resource/], { option: true }] });

const tooWide = () => {
  const limit = document.documentElement.clientWidth + 1;
  // What sits inside a box that scrolls or clips on its own does not widen the page.
  const contained = (element) => {
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (['auto', 'scroll', 'clip', 'hidden'].includes(getComputedStyle(parent).overflowX)) return true;
    }
    return false;
  };
  return Array.from(document.querySelectorAll('body *'))
    .filter(
      (element) =>
        element.getClientRects().length && element.getBoundingClientRect().right > limit && !contained(element),
    )
    .slice(0, 5)
    .map(
      (element) =>
        `${element.tagName}.${element.getAttribute('class')} ${Math.round(element.getBoundingClientRect().right)}`,
    );
};

for (const path of pages) {
  // 320 wide is also what a 1280 screen shows at 400% zoom (A11Y-07).
  test(`${path} fits at 320, 360, 640, 768 and 1280`, async ({ page }, { project }) => {
    test.skip(project.name === 'phone', 'Widths are set here');
    for (const width of [320, 360, 640, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, path);
      expect(await page.evaluate(tooWide), `${width} px`).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `${width} px scrolls sideways`,
      ).toBe(true);
    }
  });
}

test('every screen behind the sign-in fits at 320, 360, 768 and 1280', async ({ page }, { project }) => {
  test.skip(project.name === 'phone', 'Widths are set here');
  test.slow();
  await signUp(page);
  for (const path of [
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
  ]) {
    for (const width of [320, 360, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, path);
      await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
      expect(await page.evaluate(tooWide), `${path} at ${width} px`).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `${path} at ${width}`,
      ).toBe(true);
    }
  }
});

test('every admin screen fits at 320, 360, 640 and 1280', async ({ page }, { project }) => {
  test.skip(project.name === 'phone', 'Widths are set here');
  test.slow();
  await signUpAdmin(page);
  for (const path of ADMIN_PATHS) {
    // 640 wide is also a 1280 screen at 200% zoom.
    for (const width of [320, 360, 640, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await open(page, path);
      await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
      expect(await page.evaluate(tooWide), `${path} at ${width} px`).toEqual([]);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
        `${path} at ${width}`,
      ).toBe(true);
    }
  }
});

test('text can be spaced out and doubled in size without being cut off (WCAG 1.4.4, 1.4.12)', async ({ page }) => {
  for (const path of [...PUBLIC_PATHS, ...AUTH_PATHS]) {
    await open(page, path);
    await page.evaluate(() => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        'html{font-size:200%!important} *{line-height:1.5!important;letter-spacing:.12em!important;word-spacing:.16em!important} p{margin-bottom:2em!important}',
      );
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    });
    const cut = await page.evaluate(() =>
      Array.from(document.querySelectorAll('h1,h2,h3,p,a,button,label,dt,dd,summary'))
        .filter((element) => {
          const { overflowX, overflowY } = getComputedStyle(element);
          return (
            (overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 2) ||
            (overflowY !== 'visible' && element.scrollHeight > element.clientHeight + 2)
          );
        })
        .map((element) => element.outerHTML.slice(0, 120)),
    );
    expect(cut, path).toEqual([]);
  }
});

test('buttons and links that stand alone are at least 44 px high (A11Y-06)', async ({ page }) => {
  for (const path of [...PUBLIC_PATHS, ...AUTH_PATHS, '/dev/components']) {
    await open(page, path);
    const small = await page.evaluate(() => {
      const inText = (element) =>
        element.matches('a') && element.closest('p, dd, li, label') && element.closest('nav') === null;
      return Array.from(
        document.querySelectorAll(
          'button, a[href], summary, select, input:not([type=radio]):not([type=checkbox]):not([type=range])',
        ),
      )
        .filter(
          (element) =>
            element.getClientRects().length &&
            !inText(element) &&
            !element.closest('.fixed') &&
            element.getAttribute('href') !== '#main',
        )
        .map((element) => [element, element.getBoundingClientRect()])
        .filter(([, box]) => box.height < 43.5)
        .map(
          ([element, box]) => `${Math.round(box.width)}x${Math.round(box.height)} ${element.outerHTML.slice(0, 140)}`,
        );
    });
    expect(small, path).toEqual([]);
  }
});
