import { expect, open, test } from './test.js';

const visual = (page) => page.locator('[data-scene]');
/** Test browsers draw in software, which the page rightly refuses. This lets the scene run there anyway. */
const allowSoftwareGraphics = () => {
  const { getContext } = HTMLCanvasElement.prototype;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    return getContext.call(this, type, { ...options, failIfMajorPerformanceCaveat: false });
  };
  Object.defineProperty(navigator, 'hardwareConcurrency', { value: 8 });
  Object.defineProperty(navigator, 'deviceMemory', { value: 8 });
};
const sceneRequests = (page) => {
  const requests = [];
  page.on('request', (request) => /HeroScene/.test(request.url()) && requests.push(request.url()));
  return requests;
};

test('without real graphics the drawing stays and no 3D code is downloaded (3D-03)', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  const requests = sceneRequests(page);
  await open(page, '/');
  await page.waitForTimeout(1500);
  await expect(visual(page)).toHaveAttribute('data-scene', 'off');
  await expect(visual(page).locator('svg').first()).toBeVisible();
  expect(requests).toEqual([]);
});

test('a data saver keeps the drawing', async ({ page }) => {
  await page.addInitScript(allowSoftwareGraphics);
  await page.addInitScript(() => Object.defineProperty(navigator, 'connection', { value: { saveData: true } }));
  const requests = sceneRequests(page);
  await open(page, '/');
  await page.waitForTimeout(1500);
  expect(requests).toEqual([]);
});

test('the scene arrives after the page, in the same box, and then rests', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones keep the drawing, see below');
  await page.addInitScript(allowSoftwareGraphics);
  await page.addInitScript(() => {
    window.draws = 0;
    window.perFrame = 0;
    window.shift = 0;
    new PerformanceObserver((list) => list.getEntries().forEach((entry) => (window.shift += entry.value))).observe({
      type: 'layout-shift',
      buffered: true,
    });
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const draw = WebGL2RenderingContext.prototype[name];
      WebGL2RenderingContext.prototype[name] = function (...args) {
        if (!window.draws) window.firstDraw = performance.now();
        window.draws += 1;
        return draw.apply(this, args);
      };
    }
  });
  await open(page, '/');
  const before = await visual(page).boundingBox();
  await expect(visual(page)).toHaveAttribute('data-scene', 'ready', { timeout: 15_000 });
  expect(await visual(page).boundingBox()).toEqual(before);
  const paint = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0].startTime);
  expect(await page.evaluate(() => window.firstDraw)).toBeGreaterThan(paint);
  expect(await page.evaluate(() => window.shift)).toBeLessThan(0.02);

  // It stands still once the voices have settled, so it draws nothing at all.
  await expect
    .poll(
      async () => {
        const count = await page.evaluate(() => window.draws);
        await page.waitForTimeout(500);
        return (await page.evaluate(() => window.draws)) - count;
      },
      { timeout: 15_000 },
    )
    .toBe(0);
  const canvas = page.locator('[data-scene] canvas');
  const ratio = await canvas.evaluate((element) => element.width / element.clientWidth);
  expect(ratio).toBeLessThanOrEqual(1.51);
});

test('losing the graphics context brings the drawing back', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones keep the drawing, see below');
  await page.addInitScript(allowSoftwareGraphics);
  await open(page, '/');
  await expect(visual(page)).toHaveAttribute('data-scene', 'ready', { timeout: 15_000 });
  await page
    .locator('[data-scene] canvas')
    .evaluate((element) => element.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  await expect(visual(page)).toHaveAttribute('data-scene', 'failed');
  await expect(page.locator('[data-scene] canvas')).toHaveCount(0);
  await expect(visual(page).locator('svg').first()).toBeVisible();
});

test('phones keep the drawing and never download the 3D code', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'About touch devices');
  await page.addInitScript(allowSoftwareGraphics);
  const requests = sceneRequests(page);
  await open(page, '/');
  await page.waitForTimeout(1500);
  await expect(visual(page)).toHaveAttribute('data-scene', 'off');
  await expect(visual(page).locator('svg').first()).toBeVisible();
  expect(requests).toEqual([]);
});
