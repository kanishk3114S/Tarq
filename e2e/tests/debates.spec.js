import { API_ORIGIN } from '../ports.mjs';
import { codeFor, makeDebate, makeEditor, runDebate, signUp } from './people.js';
import { expect, open, test } from './test.js';

// Refused requests are part of these journeys, and browsers print every one of them.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
const API = `${API_ORIGIN}/api/v1`;
const settled = (page) => expect(page.locator('[aria-busy=true]')).toHaveCount(0);

/** This stack has all three modes open. The page of this test is told that GROUP is not, as before a launch. */
const closeGroup = (page) =>
  page.route(/\/api\/v1\/debates(\/setup|\/dbt_\w+)?(\?|$)/, async (route) => {
    const response = await route.fetch();
    const body = await response.json().catch(() => null);
    const data = body?.data;
    if (data?.modes?.group) Object.assign(data.modes.group, { available: false, reason: 'soon' });
    if (data?.group && 'available' in data.group) Object.assign(data.group, { available: false, reason: 'soon' });
    if (data?.mode === 'group') data.available = false;
    await route.fulfill(body ? { response, json: body } : { response });
  });

test('from an empty home to a saved setup, changed and discarded (DASH, SETUP, HIST-01)', async ({ page }) => {
  await signUp(page);
  await open(page, '/app');
  await expect(page.getByRole('heading', { name: 'Set up your first debate' })).toBeVisible();
  await expect(page.getByText('0 of 3 scored debates')).toBeVisible();
  await expect(page.getByText('Example', { exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'No score yet' })).toHaveCount(6);
  await page.getByRole('link', { name: 'Choose a topic' }).click();

  // Without answers to the first questions, DUO is what we suggest.
  await expect(page).toHaveURL('/app/debate/new?mode=duo');
  // A mode that is closed can be set up and saved, and not started.
  await closeGroup(page);
  await page.reload();
  await page.getByRole('radio', { name: 'GROUP' }).check();
  await expect(page).toHaveURL('/app/debate/new?mode=group');
  await expect(page.getByText('Background and arguments')).toBeVisible();
  await expect(page.getByText(/GROUP is coming soon/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start debate' })).toHaveCount(0);
  // SETUP-03: both sentences, and the recording is off until somebody turns it on.
  const keep = page.getByRole('switch', { name: 'Keep the recording of this debate' });
  await expect(keep).not.toBeChecked();
  await expect(
    page.getByText('We turn your speech into text to give feedback. Audio is deleted after that.'),
  ).toBeVisible();
  await keep.check();
  await expect(page.getByText('Audio is kept until you delete it.')).toBeVisible();
  await page.getByRole('radio', { name: 'Against' }).check();
  await page.getByRole('button', { name: 'Save setup' }).click();

  await expect(page).toHaveURL(/\/app\/debate\/dbt_/);
  await expect(page.getByText(/GROUP is not open right now. Your setup is saved until/)).toBeVisible();
  await expect(page.getByText('Kept until you delete it')).toBeVisible();
  const title = await page.getByRole('heading', { level: 1 }).innerText();
  await page.getByRole('link', { name: 'Change setup' }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: 'For', exact: true }).check();
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page).toHaveURL(/\/app\/debate\/dbt_/);
  await expect(page.getByRole('main').getByText('For', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your setup is waiting' })).toBeVisible();
  await page.getByRole('link', { name: 'Look at it' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText('No score: you discarded it')).toBeVisible();
  await page.getByRole('button', { name: 'Argue the other side' }).click();
  await expect(page.getByText('Against', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
});

test('a returning person is two taps from a saved setup (PRD 13)', async ({ page }) => {
  const person = await signUp(page);
  await makeDebate(page, person, { config: { length_minutes: 5 } });
  await open(page, '/app');
  await expect(page.getByText('Last time: 5 minutes, Beginner, English')).toBeVisible();
  await page.getByRole('link', { name: 'Set up SOLO' }).click();
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page).toHaveURL(/\/app\/debate\/dbt_/);
});

test('topics: another one, from the list, and an own one (TOPIC-04, 06, 07)', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/debate/new?mode=duo');
  await expect(page.getByText('Background and arguments')).toBeVisible();
  const topic = page.locator('p.display').first();
  const first = await topic.innerText();
  await page.getByRole('button', { name: 'Another topic' }).click();
  await expect(topic).not.toHaveText(first);

  await page.getByRole('button', { name: 'All topics' }).click();
  const list = page.getByRole('dialog', { name: 'All topics' });
  await list.getByLabel('Category').selectOption('sports');
  await expect(list.locator('[aria-busy=true]')).toHaveCount(0);
  const choice = list.getByRole('listitem').getByRole('button').first();
  await expect(choice).toContainText('Sports');
  await choice.click();
  await expect(list).toBeHidden();
  await expect(page).toHaveURL(/topic=top_/);

  await page.getByRole('button', { name: 'Write your own' }).click();
  const own = page.getByRole('dialog', { name: 'Write your own topic' });
  await expect(own.getByText('10 checks left today')).toBeVisible();
  await own.getByLabel('Your topic').fill('Too short');
  await own.getByRole('button', { name: 'Check topic' }).click();
  await expect(own.getByText('Use at least 15 characters.')).toBeVisible();
  await own.getByLabel('Your topic').fill('Schools should start at ten in the morning');
  await own.getByRole('button', { name: 'Check topic' }).click();
  await own.getByRole('button', { name: 'Use this topic' }).click();
  await expect(topic).toContainText(/schools should start at ten/i);
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/schools should start at ten/i);
});

test('history: filters live in the address, and a deleted debate can come back (HIST-02, HIST-04)', async ({
  page,
}) => {
  const person = await signUp(page);
  await open(page, '/app/history');
  await expect(page.getByRole('heading', { name: 'No debates yet' })).toBeVisible();
  await makeDebate(page, person);
  await makeDebate(page, person, { mode: 'group', config: { rounds: 4, agent_voice: false } });
  await page.reload();
  const rows = page.getByRole('main').getByRole('listitem');
  await expect(rows).toHaveCount(2);

  await page.getByLabel('Mode').selectOption('group');
  await page.getByRole('button', { name: 'Show results' }).click();
  await expect(page).toHaveURL('/app/history?mode=group');
  await expect(rows).toHaveCount(1);
  await page.reload();
  await expect(rows).toHaveCount(1);
  await expect(page.getByLabel('Mode')).toHaveValue('group');
  await page.goBack();
  await expect(rows).toHaveCount(2);
  await open(page, '/app/history?mode=duo');
  await expect(page.getByRole('heading', { name: 'Nothing matches these filters' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(rows).toHaveCount(2);

  await page
    .getByRole('button', { name: /^Delete:/ })
    .first()
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(rows).toHaveCount(1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('The debate is back.', { exact: true })).toBeVisible();
  await expect(rows).toHaveCount(2);
});

test('a running debate can be left, continued and thrown away (Journey 11)', async ({ page }) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person);
  await runDebate(person);
  await open(page, '/app');
  await expect(page.getByRole('heading', { name: 'Go on where you stopped' })).toBeVisible();
  await page.getByRole('link', { name: 'Open debate' }).click();
  await expect(page).toHaveURL(`/app/debate/${id}`);
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave and pause' }).click();
  await expect(page).toHaveURL('/app');
  await page.getByRole('link', { name: 'Open debate' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Go on' }).click();
  await expect(page.getByRole('button', { name: 'Turn on the microphone' })).toBeVisible();
  await page.getByRole('button', { name: 'Leave' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave and pause' }).click();
  await page.getByRole('link', { name: 'Open debate' }).click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByText(/^No score: /)).toBeVisible();
  await expect(page.getByText('Nothing has been said in this debate.')).toBeVisible();
});

test('somebody else’s debate does not exist', async ({ page, browser }) => {
  const other = await (await browser.newContext()).newPage();
  const { id } = await makeDebate(other, await signUp(other));
  await other.context().close();
  await signUp(page);
  await open(page, `/app/debate/${id}`);
  await expect(page.getByText('It may have been deleted, or the link is wrong.')).toBeVisible();
});

test('an open mode shows what is left today and points to the debate that is already open (SETUP-05)', async ({
  page,
}) => {
  const person = await signUp(page);
  const { id } = await makeDebate(page, person);
  await runDebate(person);
  await open(page, '/app/debate/new?mode=solo');
  await expect(page.getByText(/\d of \d SOLO debates left today/)).toBeVisible();
  await page.getByRole('button', { name: 'Start debate' }).click();
  await expect(page.getByText(/You already have a debate open/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open debate' })).toHaveAttribute('href', `/app/debate/${id}`);
});

test('every screen says why it cannot load, and Retry works; one broken block leaves the rest (DASH-03)', async ({
  page,
}) => {
  test.slow();
  await signUp(page);
  let broken = true;
  for (const [path, call] of [
    ['/app', 'dashboard'],
    ['/app/progress', 'dashboard'],
    ['/app/history', 'debates?'],
    ['/app/debate/new', 'debates/setup'],
  ]) {
    broken = true;
    const matches = (url) => url.href.startsWith(`${API}/${call}`);
    await page.route(matches, (route) => (broken ? route.abort() : route.continue()));
    await open(page, path);
    await expect(page.getByRole('heading', { name: "That didn't load" })).toBeVisible();
    await expect(page.getByText(/req_[0-9a-f]{32}/)).toBeVisible();
    broken = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: "That didn't load" })).toHaveCount(0);
    await settled(page);
    await page.unroute(matches);
  }
  await page.route(`${API}/dashboard`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.recent = { ok: false, data: null };
    await route.fulfill({ response, json: body });
  });
  await open(page, '/app');
  await expect(page.getByRole('heading', { name: "This part didn't load" })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Start a debate' })).toBeVisible();
});

test('offline is said, and what was there stays', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/history');
  await expect(page.getByRole('heading', { name: 'No debates yet' })).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByText(/You are offline/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No debates yet' })).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText(/You are offline/)).toHaveCount(0);
});

test('the topic editor: hidden, opened with a code, a topic written and published (ADMIN-01..03)', async ({ page }) => {
  const person = await signUp(page);
  await open(page, '/admin/topics');
  await expect(page).toHaveURL('/app');
  await expect(page.getByRole('link', { name: 'Admin', exact: true })).toHaveCount(0);

  await makeEditor(person);
  await page.reload();
  await page.getByRole('link', { name: 'Admin', exact: true }).click();
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('Six-digit code').fill(await codeFor(person.email, 2));
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Topics' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible();

  await page.getByRole('link', { name: 'New topic' }).click();
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByLabel('Title').first()).toBeFocused();
  const slug = `test-topic-${Date.now()}`;
  const title = `Cities should close their centres to cars ${Date.now()}`;
  for (const index of [0, 1, 2]) await page.getByLabel('Title').nth(index).fill(title);
  await page.getByLabel('Background').first().fill('Some cities have done this. Others tried and stopped.');
  await page.getByLabel('One argument for').first().fill('Streets become safer.');
  await page.getByLabel('One argument against').first().fill('Shops lose customers.');
  await page.getByLabel('Address').fill(slug);
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page).toHaveURL(/\/admin\/topics\/top_/);
  await expect(page.getByText('Draft', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Publish' }).click();
  await page.getByRole('dialog', { name: 'Publish this topic?' }).getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByText('Published', { exact: true })).toBeVisible();
  const { data } = await (await page.request.get(`${API}/topics/${page.url().split('/').at(-1)}`)).json();
  expect(data.titles.en).toBe(title);

  // Taken back, so other tests do not get it.
  await page.getByRole('button', { name: 'Retire' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Retire' }).click();
  await expect(page.getByText('Retired', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'All topics' }).click();
  await page.getByRole('link', { name: 'New topic' }).click();
  await page.getByLabel('Address').fill(slug);
  for (const index of [0, 1, 2]) await page.getByLabel('Title').nth(index).fill(title);
  await page.getByLabel('Background').first().fill('Some cities have done this.');
  await page.getByLabel('One argument for').first().fill('Streets become safer.');
  await page.getByLabel('One argument against').first().fill('Shops lose customers.');
  await page.getByRole('button', { name: 'Save as draft' }).click();
  await expect(page.getByText('Another topic has this address.')).toBeVisible();
});
