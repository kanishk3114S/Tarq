/**
 * Core Web Vitals of the production build on a mid-range phone with a slow connection (PRD 54.1).
 * Lighthouse measures loading. Interaction delay is measured separately, on a processor slowed down four times.
 */
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';
import { createWebServer } from '../web-server/server.mjs';
import { root } from './env.mjs';

const PORT = 5290;
const DEBUG_PORT = 9333;
const server = await createWebServer({
  root: `${root}apps/web/dist-production`,
  apiOrigin: 'https://api.tarq.example',
});
await new Promise((resolve) => server.listen(PORT, '127.0.0.1', resolve));
const browser = await chromium.launch({ args: [`--remote-debugging-port=${DEBUG_PORT}`] });
/** Web Vitals look at the 75th percentile of page loads, and at the slowest interaction in each. */
const LOADS = 5;
let failed = false;
const report = (line, ok) => {
  failed ||= !ok;
  console.log(`Speed check: ${line}${ok ? '' : '  OVER'}`);
};

/** One visit on a slowed phone: open a folder, switch the sample language, open a question, go to the form. */
async function interact() {
  const page = await browser.newPage({ viewport: { width: 360, height: 640 }, hasTouch: true });
  const cdp = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    window.slowest = { duration: 0 };
    new PerformanceObserver((list) => {
      for (const { duration, interactionId, target } of list.getEntries())
        if (interactionId && duration > window.slowest.duration)
          window.slowest = { duration, name: target?.textContent?.trim().slice(0, 30) || target?.nodeName };
    }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  });
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => document.documentElement.dataset.ready === 'true');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // Raw touches: Playwright's own actions run scripts in the page, and those would be measured too.
  const settle = () => page.waitForTimeout(400);
  const tap = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    await settle();
    const { x, y, width, height } = await locator.boundingBox();
    const touchPoints = [{ x: x + width / 2, y: y + height / 2 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settle();
  };
  await tap(page.locator('.folder-button').first());
  await tap(page.locator('#sample label').nth(1));
  await tap(page.locator('section[aria-labelledby=faq-title] summary').first());
  await tap(page.getByRole('link', { name: 'Start debating' }).first());
  await page.getByRole('heading', { name: 'Create your account' }).waitFor({ timeout: 5000 });
  const slowest = await page.evaluate(() => window.slowest);
  await page.close();
  return slowest;
}

try {
  for (const path of process.argv[2] ? [process.argv[2]] : ['/', '/how-scoring-works']) {
    const { lhr } = await lighthouse(`http://localhost:${PORT}${path}`, {
      port: DEBUG_PORT,
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    });
    if (lhr.runtimeError) throw new Error(lhr.runtimeError.message);
    const value = (id) => lhr.audits[id].numericValue;
    const [lcp, cls, tbt, fcp] = [
      'largest-contentful-paint',
      'cumulative-layout-shift',
      'total-blocking-time',
      'first-contentful-paint',
    ].map(value);
    const scores = Object.values(lhr.categories)
      .map(({ title, score }) => `${title} ${Math.round(score * 100)}`)
      .join(', ');
    report(
      `${path} LCP ${(lcp / 1000).toFixed(2)} s (2.5), CLS ${cls.toFixed(3)} (0.1), FCP ${(fcp / 1000).toFixed(2)} s, TBT ${Math.round(tbt)} ms`,
      lcp <= 2500 && cls <= 0.1,
    );
    console.log(`  ${scores}`);
    for (const { title, score, scoreDisplayMode, id } of Object.values(lhr.audits))
      if (score !== null && score < 0.9 && scoreDisplayMode === 'binary') console.log(`  not passed: ${id}: ${title}`);
  }

  const loads = [];
  for (let load = 0; load < LOADS; load += 1) loads.push(await interact());
  loads.sort((one, other) => one.duration - other.duration);
  const { duration } = loads[Math.ceil(LOADS * 0.75) - 1];
  report(
    `/ INP ${duration} ms (200), slowest in each of ${LOADS} loads: ${loads.map((load) => `${load.duration} on "${load.name}"`).join(', ')}`,
    duration > 0 && duration <= 200,
  );
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
