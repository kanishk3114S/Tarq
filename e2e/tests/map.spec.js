import { addMissing, practise, signUp } from './people.js';
import { expect, open, test } from './test.js';

// Refused requests are part of this, and browsers print every one of them.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
const settled = (page) => expect(page.locator('[aria-busy=true]')).toHaveCount(0);

test('from the report to the map, in both shapes, and to the place (MAP-01 to MAP-04)', async ({ page }, info) => {
  const phone = info.project.name === 'phone';
  const person = await signUp(page);
  const { id } = await practise(page, person);
  await addMissing(person);
  await open(page, `/app/debate/${id}/report`);
  await page.getByRole('link', { name: 'See the map of your argument' }).click();
  await expect(page).toHaveURL(`/app/debate/${id}/map`);
  await expect(page.getByRole('heading', { name: 'Map of your argument' })).toBeVisible();
  await settled(page);
  await expect(page.getByRole('radio', { name: phone ? 'Outline' : 'Map', exact: true })).toBeChecked();
  const points = page.getByRole('main').getByRole('listitem').getByRole('link');
  const count = await points.count();
  expect(count).toBeGreaterThan(5);
  const texts = await points.allInnerTexts();
  await expect(page.getByText('Position', { exact: true })).toHaveCount(1);
  await expect(page.getByText('speaks against it').first()).toBeVisible();

  await expect(page.getByText('AI-added', { exact: true })).toHaveCount(2);
  await expect(page.getByText('You left this view out.')).toBeVisible();

  await page.getByText(phone ? 'Map' : 'Outline', { exact: true }).click();
  await expect(points).toHaveCount(count);
  expect((await points.allInnerTexts()).toSorted()).toEqual(texts.toSorted());
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await points.last().click();
  await expect(page).toHaveURL(new RegExp(`/app/debate/${id}/replay\\?at=trn_`));
});

test('no map says why, and a failure can be tried again (MAP-03)', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await practise(page, person);
  const none = { status: 'unavailable', reason: 'older_report', nodes: [], edges: [] };
  const answer = (body, status = 200) => ({
    status,
    contentType: 'application/json',
    headers: { 'access-control-allow-origin': new URL(page.url()).origin, 'access-control-allow-credentials': 'true' },
    body: JSON.stringify(body),
  });
  await open(page, '/app');
  await page.route(/\/argument-map$/, (route) => route.fulfill(answer({ success: true, data: none, meta: {} })));
  await open(page, `/app/debate/${id}/map`);
  await expect(page.getByRole('heading', { name: 'No map for this debate' })).toBeVisible();
  await expect(page.getByText(/made before maps existed/)).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.route(/\/argument-map$/, (route) => route.abort());
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 20_000 });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Position', { exact: true })).toBeVisible();
});
