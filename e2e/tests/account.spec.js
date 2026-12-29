import { API_ORIGIN } from '../ports.mjs';
import { codeFor, expireCodes, newPerson, signIn, signUp } from './people.js';
import { expect, open, test } from './test.js';

// Refused requests are part of these journeys, and browsers print every one of them.
test.use({ allowedErrors: [[/Failed to load resource/], { option: true }] });

const fillRegistration = async (page, person) => {
  await page.getByLabel('Full name').fill(person.name);
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(person.password);
  await page.getByRole('checkbox', { name: /18 or older/ }).check();
  await page.getByRole('checkbox', { name: /accept the terms/ }).check();
};

test('Journey 1: register, wrong code, expired code, right code, skip the questions, home', async ({ page }) => {
  const person = newPerson();
  await open(page, '/');
  await page.getByRole('link', { name: 'Start debating' }).first().click();
  await expect(page).toHaveURL('/register');

  // Nothing is sent until everything is there, and the first problem gets focus.
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Full name')).toBeFocused();
  await expect(page.getByText('TARQ is only for people who are 18 or older.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /18 or older/ })).not.toBeChecked();

  await fillRegistration(page, person);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL('/verify');
  expect(page.url()).not.toContain('@');
  await expect(page.getByText(person.email)).toBeVisible();
  const field = page.getByLabel('Six-digit code');
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('autocomplete', 'one-time-code');
  await expect(field).toHaveAttribute('inputmode', 'numeric');
  await expect(page.getByRole('button', { name: /New code in 0:5|New code in 1:00/ })).toBeDisabled();

  const first = await codeFor(person.email);
  const wrong = first === '000000' ? '000001' : '000000';
  await field.fill(wrong);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert').getByText("That code isn't right.")).toBeVisible();
  await expect(field).toHaveValue('');

  await expireCodes(person.email);
  await field.fill(first);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('That code has run out. Ask for a new one.')).toBeVisible();

  // The page still shows the waiting time from before. After a reload the registration is still known.
  await page.reload();
  await expect(page.getByText(person.email)).toBeVisible();
  await page.clock.install();
  await page.clock.runFor(61_000);
  await page.getByRole('button', { name: 'Send a new code' }).click();
  await expect(page.getByText('A new code is on its way.')).toBeVisible();
  // Pasted with the spaces some mail programs add.
  const second = await codeFor(person.email, 2);
  await field.evaluate(
    (element, text) => {
      element.focus();
      document.execCommand('insertText', false, text);
    },
    `${second.slice(0, 3)} ${second.slice(3)}`,
  );
  await expect(field).toHaveValue(second);
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/app/onboarding');
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Start with this one' })).toBeVisible();
  await page.getByRole('link', { name: 'Go to home' }).click();
  await expect(page).toHaveURL('/app');
  await expect(page.getByRole('heading', { name: 'Hello, Asha' })).toBeVisible();

  // Nothing about the session is where a script could read it later.
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]),
  );
  expect(stored).not.toMatch(/eyJ|tarq_refresh|@/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hello, Asha' })).toBeVisible();
});

test('the four questions are saved one by one and end in a debate that fits', async ({ page }) => {
  await signUp(page, { onboarded: false });
  await open(page, '/app');
  await expect(page).toHaveURL('/app/onboarding');
  await page.getByLabel('Name shown in debates').fill('Asha');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('radio', { name: /Hinglish/ }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'What do you want to get better at?' })).toBeFocused();
  // Coming back later continues where it stopped.
  await page.reload();
  await page.getByRole('checkbox', { name: 'Interviews' }).check();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('radio', { name: 'Often' }).check();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'SOLO, 2 minutes' })).toBeVisible();
  await expect(page.getByText('Advanced, Hinglish')).toBeVisible();
  await page.getByRole('link', { name: 'Go to home' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Asha' })).toBeVisible();
});

test('Journey 9: two devices, then sign out everywhere', async ({ page, browser }) => {
  const person = await signUp(page);
  const other = await browser.newContext();
  const phone = await other.newPage();
  await signIn(phone, person);
  await open(phone, '/app');
  await expect(phone.getByRole('heading', { name: /Hello/ })).toBeVisible();

  await open(page, '/app/settings/security');
  await expect(page.getByRole('button', { name: /End session on/ })).toHaveCount(1);
  await expect(page.getByText('This device')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out everywhere' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out everywhere' }).click();
  await expect(page).toHaveURL('/login');

  await phone.reload();
  await expect(phone).toHaveURL('/login');
  await other.close();
});

test('ending one session signs out that device only', async ({ page, browser }) => {
  const person = await signUp(page);
  const other = await browser.newContext();
  const phone = await other.newPage();
  await signIn(phone, person);
  await open(phone, '/app/settings/account');
  await phone.getByLabel('About you').fill('Half written');

  await open(page, '/app/settings/security');
  await page.getByRole('button', { name: /End session on/ }).click();
  await expect(page.getByText('Session ended.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /End session on/ })).toHaveCount(0);

  // AUTH-14: the other device is asked to sign in, and what was typed there is still there.
  await phone.getByRole('button', { name: 'Save' }).click();
  const dialog = phone.getByRole('dialog', { name: 'Sign in to go on' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(person.email)).toBeVisible();
  await dialog.getByLabel('Password', { exact: true }).fill(person.password);
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(phone.getByLabel('About you')).toHaveValue('Half written');
  await phone.getByRole('button', { name: 'Save' }).click();
  await expect(phone.getByText('Saved', { exact: true })).toBeVisible();
  await other.close();
});

test('tabs share one session: they renew it at the same moment and sign out together (AUTH-12)', async ({ page }) => {
  await signUp(page);
  const second = await page.context().newPage();
  const refreshes = [];
  for (const tab of [page, second])
    tab.on('response', (response) => {
      if (response.url().endsWith('/auth/refresh')) refreshes.push(response.status());
    });
  await Promise.all([open(page, '/app'), open(second, '/app')]);
  // Leaving a page cuts off its answer. The cookie from it is lost, and the server allows for that.
  await Promise.all([page.reload(), second.reload()]);
  for (let round = 0; round < 3; round += 1) {
    await Promise.all([page.reload(), second.reload()]);
    await expect(page.getByRole('heading', { name: /Hello/ })).toBeVisible();
    await expect(second.getByRole('heading', { name: /Hello/ })).toBeVisible();
  }
  expect(refreshes.length).toBeGreaterThanOrEqual(6);
  expect(refreshes.filter((status) => status !== 200)).toEqual([]);

  await open(page, '/app/settings/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  await expect(second).toHaveURL('/login');
});

test('settings show at once, stay after a reload, and go back when saving fails (SET-01)', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/settings/accessibility');
  await page.getByRole('switch', { name: 'Larger text' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
  // Waiting for a quiet network is no proof: that state was reached before the click.
  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.request().postData().includes('motion'),
  );
  await page.getByText('Less', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
  expect((await saved).status()).toBe(200);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('switch', { name: 'Larger text' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');

  await page.route(`${API_ORIGIN}/api/v1/users/me/settings`, (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.continue(),
  );
  await page.getByRole('switch', { name: 'Larger text' }).click();
  await expect(page.getByText('Not saved. We put the old value back.', { exact: true })).toBeVisible();
  await expect(page.getByRole('switch', { name: 'Larger text' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
});

test('sound: the microphone is chosen and tried here, and volume and speed are kept (PRD 19.3)', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/settings/audio');
  await page.getByRole('button', { name: 'Turn on the microphone' }).click();
  await expect(page.getByText('Say something. We record three seconds and play them back to you.')).toBeVisible();
  const microphone = page.getByLabel('Microphone', { exact: true });
  await expect(microphone).toBeEnabled();
  const names = await microphone.locator('option').allTextContents();
  expect(names[0]).toBe('The usual one');
  if (names.length > 1) {
    await microphone.selectOption({ index: 1 });
    await page.reload();
    await expect(microphone).not.toHaveValue('');
  }
  const saved = page.waitForResponse((response) => response.request().method() === 'PATCH');
  await page.getByRole('slider', { name: 'How loud' }).press('ArrowLeft');
  expect((await saved).status()).toBe(200);

  await open(page, '/app/settings/debate');
  const speed = page.getByRole('slider', { name: 'How fast answers are spoken' });
  await speed.press('End');
  await expect(speed).toHaveValue('1.2');
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.getByText(/No voice has been listened to and approved yet/)).toBeVisible();
  await open(page, '/app/settings/security');
  await expect(page.getByText('Unknown location')).toBeVisible();
});

test('the way around is a bar under the thumb on a phone and a rail on a wide screen', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/settings/account');
  const box = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
  const { width, height } = page.viewportSize();
  if (width < 768) expect(Math.round(box.y + box.height)).toBe(height);
  else expect([box.x, box.y, box.height]).toEqual([0, 0, height]);
});

test('consents are separate and off until somebody turns them on (REC-02)', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/settings/privacy');
  const keep = page.getByRole('switch', { name: 'Keep my recordings' });
  const improve = page.getByRole('switch', { name: 'Use my debates to improve TARQ' });
  await expect(keep).not.toBeChecked();
  await expect(improve).not.toBeChecked();
  await keep.check();
  await expect(improve).not.toBeChecked();
  await expect(page.getByLabel('Delete recordings after')).toBeVisible();
});

test('a screen that cannot load says why, offers Retry and names the request', async ({ page }) => {
  await signUp(page);
  let broken = true;
  await page.route('**/users/me/sessions', (route) => (broken ? route.abort() : route.continue()));
  await open(page, '/app/settings/security');
  await expect(page.getByRole('heading', { name: "That didn't load" })).toBeVisible();
  await expect(page.getByText(/req_[0-9a-f]{32}/)).toBeVisible();
  broken = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('This device')).toBeVisible();
});

test('sign in with a code, a wrong password, and a forgotten one', async ({ page, browser }) => {
  const person = await signUp(page);
  const context = await browser.newContext();
  const fresh = await context.newPage();
  await open(fresh, '/app/settings/debate');
  await expect(fresh).toHaveURL('/login');
  await fresh.getByLabel('Email').fill(person.email);
  await fresh.getByLabel('Password', { exact: true }).fill('not the right one');
  await fresh.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(fresh.getByText('Email or password is incorrect.')).toBeVisible();

  await fresh.getByRole('button', { name: 'Email me a code instead' }).click();
  await expect(fresh).toHaveURL('/verify');
  await fresh.getByLabel('Six-digit code').fill(await codeFor(person.email, 2));
  await fresh.getByRole('button', { name: 'Continue' }).click();
  // Back to the page they wanted.
  await expect(fresh).toHaveURL('/app/settings/debate');
  await context.close();

  const another = await (await browser.newContext()).newPage();
  await open(another, '/forgot-password');
  await another.getByLabel('Email').fill(person.email);
  await another.getByRole('button', { name: 'Send code' }).click();
  await expect(another).toHaveURL('/reset-password');
  await another.getByLabel('Six-digit code').fill(await codeFor(person.email, 3));
  await another.getByLabel('New password').fill(`${person.password} again`);
  await another.getByRole('button', { name: 'Change password' }).click();
  await expect(another.getByText('Your password is changed.')).toBeVisible();
  await expect(another.getByLabel('Email')).toHaveValue(person.email);
  await another.context().close();
  await page.goto('/app');
  await expect(page).toHaveURL('/login');
});

test('a picture is prepared, shown and removed', async ({ page }) => {
  await signUp(page);
  await open(page, '/app/settings/account');
  await page
    .getByLabel('Choose a picture')
    .first()
    .setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not a picture'),
    });
  await expect(page.getByText('Use a JPEG, PNG or WebP picture.')).toBeVisible();
  const png = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 200;
    canvas.getContext('2d').fillRect(0, 0, 300, 200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page
    .getByLabel('Choose a picture')
    .first()
    .setInputFiles({
      name: 'me.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    });
  await expect(page.getByRole('img', { name: 'Your picture' })).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('img', { name: 'Your picture' })).toHaveCount(0);
});

test('deleting an account needs a code, signs out, and signing in again cancels it', async ({ page }) => {
  const person = await signUp(page);
  await open(page, '/app/settings/account');
  await page.getByRole('button', { name: 'Delete my account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await dialog.getByLabel('Six-digit code').fill(await codeFor(person.email, 2));
  await dialog.getByRole('button', { name: 'Delete account' }).click();
  await expect(page).toHaveURL('/login');
  await expect(page.getByText(/Your account will be deleted on/)).toBeVisible();
  await page.getByLabel('Email').fill(person.email);
  await page.getByLabel('Password', { exact: true }).fill(person.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Hello/ })).toBeVisible();
});
