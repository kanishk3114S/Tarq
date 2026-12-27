/**
 * Pictures of every public screen for docs/phase-reports/screenshots/after-v2. Run `npm run build:production` first.
 * Give part of a name to take only those: `node e2e/screenshots.mjs hero landing`. OUT changes the folder.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { createWebServer } from '../infra/web-server/server.mjs';
import { root } from '../infra/scripts/env.mjs';

const folder = process.env.OUT ?? `${root}docs/phase-reports/screenshots/after-v2`;
const wanted = process.argv.slice(2);
mkdirSync(folder, { recursive: true });
const serve = async (build) => {
  const server = await createWebServer({ root: `${root}apps/web/${build}`, apiOrigin: 'https://api.tarq.example' });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, origin: `http://localhost:${server.address().port}` };
};
const { server, origin } = await serve('dist-production');
const browser = await chromium.launch();
const sizes = {
  desktop: { width: 1280, height: 720 },
  wide: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  phone: { width: 360, height: 800 },
};

const open = async (size, path = '/', still = true) => {
  const page = await browser.newPage({
    viewport: sizes[size],
    reducedMotion: still ? 'reduce' : 'no-preference',
    bypassCSP: true,
    hasTouch: size === 'phone',
  });
  await page.goto(origin + path);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await page.evaluate(() => document.fonts.ready);
  // A full page picture is taller than any screen, so the browser would skip the sections below.
  await page.addStyleTag({ content: '.later { content-visibility: visible !important }' });
  return page;
};
const whole = (page, path) => page.screenshot({ path, fullPage: true });
/** One section by itself, without the header that would float over the middle of it. */
const section = async (page, path, id) => {
  await page.addStyleTag({ content: 'header, a[href="#main"] { visibility: hidden !important }' });
  await page.locator(`section[aria-labelledby="${id}"]`).screenshot({ path });
};

const shots = [
  ...Object.keys(sizes).flatMap((size) => [
    [`hero-static-${size}`, size, (page, path) => page.screenshot({ path })],
    [`landing-${size}`, size, whole],
  ]),
  ...['desktop', 'phone'].flatMap((size) => [
    [`scoring-${size}`, size, whole, '/how-scoring-works'],
    [`about-${size}`, size, whole, '/about'],
    [`privacy-${size}`, size, whole, '/privacy'],
    [`terms-${size}`, size, whole, '/terms'],
    [`not-found-${size}`, size, whole, '/nothing-here'],
    [
      `start-dialog-${size}`,
      size,
      async (page, path) => {
        await page.getByRole('button', { name: 'Start debating' }).first().click();
        await page.getByRole('dialog').waitFor();
        await page.screenshot({ path });
      },
    ],
    [
      `folders-open-${size}`,
      size,
      async (page, path) => {
        const fronts = page.locator('.folder-button');
        await fronts.nth(0).click();
        await fronts.nth(2).click();
        await section(page, path, 'modes-title');
      },
    ],
  ]),
  ...['desktop', 'wide', 'tablet', 'phone'].map((size) => [
    `bento-${size}`,
    size,
    (page, path) => section(page, path, 'scoring-title'),
  ]),
  ['report-english', 'wide', (page, path) => section(page, path, 'sample-title')],
  [
    'report-hinglish',
    'wide',
    async (page, path) => {
      await page.locator('#sample').getByText('Hinglish', { exact: true }).click();
      await section(page, path, 'sample-title');
    },
  ],
  // The next ones move, so they are taken after the movement has settled.
  ...['desktop', 'wide'].map((size) => [
    `hero-3d-${size}`,
    size,
    async (page, path) => {
      await page.mouse.move(700, 80);
      await page.locator('[data-scene="ready"]').waitFor({ timeout: 20_000 });
      const { width, height } = sizes[size];
      await page.mouse.move(width * 0.68, height * 0.72, { steps: 6 });
      await page.waitForTimeout(1200);
      await page.screenshot({ path });
    },
    '/',
    false,
  ]),
  [
    'folder-hover',
    'wide',
    async (page, path) => {
      const folder = page.locator('.folder').nth(1);
      await folder.scrollIntoViewIfNeeded();
      await page.waitForTimeout(700);
      await folder.hover({ position: { x: 260, y: 330 } });
      await page.waitForTimeout(700);
      await section(page, path, 'modes-title');
    },
    '/',
    false,
  ],
  [
    'trend-tooltip',
    'wide',
    async (page, path) => {
      await page.getByRole('slider').first().hover();
      await section(page, path, 'scoring-title');
    },
  ],
];

const queue = shots.filter(([name]) => !wanted.length || wanted.some((part) => name.includes(part)));
const taken = queue.length;
const failures = [];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let shot = queue.shift(); shot; shot = queue.shift()) {
      const [name, size, take, path, still] = shot;
      const page = await open(size, path, still);
      await take(page, `${folder}/${name}.png`).catch((error) => failures.push(`${name}: ${error.message}`));
      await page.close();
    }
  }),
);
await browser.close();
server.close();
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`Saved ${taken} pictures to ${folder}`);
