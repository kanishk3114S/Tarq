import { addPractice, addSpeech, practise, signUp, unsubscribeToken } from './people.js';
import { expect, open, test } from './test.js';

// Refused requests are part of these journeys, and browsers print every one of them.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });
const settled = (page) => expect(page.locator('[aria-busy=true]')).toHaveCount(0);

test('a finished report waits in the bell, and opening it settles the message (NOTIF, PRD 25)', async ({ page }) => {
  const person = await signUp(page);
  await open(page, '/app');
  await page.getByRole('button', { name: 'Messages', exact: true }).click();
  await expect(page.getByText('No messages')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('No messages')).toHaveCount(0);

  const { id } = await practise(page, person);
  await page.reload();
  const bell = page.getByRole('button', { name: 'Messages, 1 new' });
  await expect(bell).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your report is ready' })).toBeVisible();
  await bell.click();
  const inbox = page.getByRole('dialog', { name: 'Messages' });
  await expect(inbox.getByRole('link', { name: /^Your report is ready/ })).toBeVisible();
  await inbox.getByRole('link', { name: /^Your report is ready/ }).click();
  await expect(page).toHaveURL(`/app/debate/${id}/report`);
  await expect(page.getByRole('button', { name: 'Messages', exact: true })).toBeVisible();
  // Home goes on offering a report until it was really on the screen.
  await expect(page.getByRole('heading', { name: 'What was said' })).toBeVisible();
  await open(page, '/app');
  await expect(page.getByRole('heading', { name: 'Your report is ready' })).toHaveCount(0);
});

test('all messages at once; a failure puts the number back', async ({ page }) => {
  const person = await signUp(page);
  await practise(page, person);
  await open(page, '/app');
  await page.getByRole('button', { name: 'Messages, 1 new' }).click();
  await page.route(/\/notifications\/read$/, (route) => route.abort());
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByText('That was not saved', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Messages', exact: true })).toBeVisible();
});

test('every kind of message has its switches, and one click in an email ends them (NOTIF-01)', async ({ page }) => {
  const person = await signUp(page);
  await open(page, '/app/settings/notifications');
  const week = page.getByRole('group', { name: 'Your week' }).getByRole('switch', { name: 'By email' });
  await expect(week).not.toBeChecked();
  const streak = page.getByRole('group', { name: 'Streak reminder' }).getByRole('switch', { name: 'In the app' });
  await expect(streak).not.toBeChecked();
  await week.click();
  await streak.click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(week).toBeChecked();
  await expect(streak).toBeChecked();
  await expect(page.getByText(/You always hear about these/)).toBeVisible();

  await open(page, `/unsubscribe#${await unsubscribeToken(person)}`);
  await expect(page.getByRole('heading', { name: 'Done' })).toBeVisible();
  await expect(page.getByText(/You will not get weekly emails any more/)).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await page.getByRole('link', { name: 'Go to your message settings' }).click();
  await expect(week).not.toBeChecked();
  await expect(streak).toBeChecked();

  await open(page, '/unsubscribe#nonsense');
  await expect(page.getByText(/This link is not complete/)).toBeVisible();
});

test('progress from real numbers: trend, average, what comes back, first and latest (ANA-01, ANA-02)', async ({
  page,
}) => {
  const person = await signUp(page);
  await practise(page, person);
  await addPractice(person);
  await open(page, '/app/progress');
  await settled(page);
  await expect(page.getByText('Overall score, SOLO.')).toBeVisible();
  await expect(page.getByText('Average of the last three').first()).toBeVisible();
  await page.getByText('Show the numbers').first().click();
  const table = page.getByRole('table', { name: 'Overall score, SOLO' });
  await expect(table.getByRole('row')).toHaveCount(10);
  await expect(table.getByRole('columnheader', { name: 'Average of the last three' })).toBeVisible();
  const recurring = page.getByRole('region', { name: 'What keeps coming back' });
  await expect(recurring.getByRole('heading', { name: 'A claim without support' })).toBeVisible();
  expect(await recurring.getByRole('link').count()).toBeGreaterThanOrEqual(3);
  await expect(page.getByRole('region', { name: 'First and latest try' }).getByText(/2 tries/)).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'What you practise' }).getByText('Over 9 finished debates.'),
  ).toBeVisible();

  await open(page, '/app');
  await expect(page.getByText(/Your skills are close together|Work on this next/).first()).toBeVisible();
});

test('the topic of today: taken on, done, and the day counts (PRD 24)', async ({ page }) => {
  const person = await signUp(page);
  await open(page, '/app');
  await page.getByRole('link', { name: 'Take it on' }).click();
  await expect(page).toHaveURL('/app/daily');
  await settled(page);
  // The address changes before the page does, and home has headings and this link too.
  const topic = await page.locator('h2#topic').innerText();
  const take = page.getByRole('link', { name: 'Take it on' });
  const id = new URL(await take.getAttribute('href'), page.url()).searchParams.get('topic');
  await take.click();
  await expect(page.getByText(topic, { exact: true })).toBeVisible();
  await practise(page, person, { topic: { topic_id: id } });
  await open(page, '/app/daily');
  await expect(page.getByText('You debated this today')).toBeVisible();
  await expect(page.getByText('Today counts already.')).toBeVisible();
  await expect(page.getByText('You practised on 1 of the last 35 days.')).toBeAttached();
  await expect(page.getByText(/^Reached on/)).toHaveCount(1);
  await expect(page.getByText('1 of 13 so far')).toBeVisible();
});

test('speech has a tab of its own, with facts and the way to each place (SPEECH-01 to SPEECH-03)', async ({ page }) => {
  const person = await signUp(page);
  await open(page, '/app/progress');
  await page.getByRole('tab', { name: 'Speech' }).click();
  await expect(page.getByRole('heading', { name: 'Speak in a debate first' })).toBeVisible();

  await practise(page, person);
  await page.reload();
  await page.getByRole('tab', { name: 'Speech' }).click();
  await expect(page.getByRole('heading', { name: 'Speak in a debate first' })).toBeVisible();

  await addPractice(person);
  await addSpeech(person);
  await page.reload();
  await page.getByRole('tab', { name: 'Speech' }).click();
  await expect(page.getByText('How you speak never changes a score.')).toBeVisible();
  await expect(page.getByText(/You usually speak at \d+ to \d+/)).toBeVisible();
  await expect(page.getByText(/The longest was 3\.4 seconds/)).toBeVisible();
  await expect(page.getByText('at the end of the day a', { exact: true })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Your spoken debates' }).getByRole('row')).toHaveCount(10);
  await page.getByLabel('Debate', { exact: true }).selectOption({ index: 8 });
  await expect(page.getByText(/The longest was 2\.6 seconds/)).toBeVisible();
  // Nothing that sounds like a judgement of the person.
  await expect(page.getByText(/accent|confiden|personality|emotion|pronunciation/i)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('link', { name: /costs very little, and, like/ }).click();
  await expect(page).toHaveURL(/\/replay\?at=trn_/);
});
