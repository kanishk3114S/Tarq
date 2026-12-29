import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { assertContract } from '../src/platform/contracts.js';
import { PASSWORD, PHONE, startAccounts } from './people.js';

let app;
beforeAll(async () => {
  app = await startAccounts(9, {
    env: { COUNTRY_HEADER: 'cf-ipcountry' },
    limits: {
      otp_cooldown_seconds: 1,
      otp_per_ip_hour: 10_000,
      password_per_ip_window: 10_000,
      password_slow_seconds: 1,
    },
  });
});
afterAll(() => app?.stop());
const users = () => app.db.collection('users');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const wrongCode = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('registration', () => {
  test('a user exists only after the code is right (D-10, AUTH-01)', async () => {
    const email = app.newEmail();
    const browser = app.browser();
    const started = await browser.post('/auth/register', app.form(email.toUpperCase()));
    expect(started.status).toBe(202);
    assertContract('auth-code-sent', started.data);
    expect(await users().findOne({ email })).toBeNull();
    const code = await app.codeFor(email);
    const id = started.data.registration_id;
    const wrong = await browser.post('/auth/verify-email', { registration_id: id, code: wrongCode(code) });
    expect([wrong.status, wrong.error.code]).toEqual([401, 'OTP_INVALID']);
    const done = await browser.post('/auth/verify-email', { registration_id: id, code });
    expect(done.status).toBe(200);
    assertContract('auth-session', done.data);
    expect(done.setCookie).toMatch(/HttpOnly/);
    expect(done.setCookie).toMatch(/SameSite=Strict/);
    expect(done.setCookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(JSON.stringify(done.json)).not.toContain(browser.state.cookie);

    const saved = await users().findOne({ email });
    expect(saved.password_hash).toMatch(/^\$argon2id\$/);
    expect(saved.adult_confirmed_at).toBeInstanceOf(Date);
    expect(saved.settings.privacy).toMatchObject({ keep_audio: false, improvement: false });
    const consents = await app.db.collection('consents').find({ user_id: saved._id }).toArray();
    expect(consents.map(({ purpose }) => purpose).sort()).toEqual(['privacy', 'terms']);
    const again = await browser.post('/auth/verify-email', { registration_id: id, code });
    expect(again.error.code).toBe('OTP_EXPIRED');
  });

  test('two equal codes at the same moment make one user (AUTH-02)', async () => {
    const email = app.newEmail();
    const { data } = await app.browser().post('/auth/register', app.form(email));
    const code = await app.codeFor(email);
    const answers = await Promise.all(
      Array.from({ length: 12 }, () =>
        app.browser().post('/auth/verify-email', { registration_id: data.registration_id, code }),
      ),
    );
    expect(answers.filter(({ status }) => status === 200)).toHaveLength(1);
    expect(await users().countDocuments({ email })).toBe(1);
  });

  test('five wrong codes destroy the code (AUTH-01)', async () => {
    const email = app.newEmail();
    const browser = app.browser();
    const { data } = await browser.post('/auth/register', app.form(email));
    const code = await app.codeFor(email);
    for (let index = 0; index < 5; index += 1) {
      const { error } = await browser.post('/auth/verify-email', {
        registration_id: data.registration_id,
        code: wrongCode(code),
      });
      expect(error.code).toBe('OTP_INVALID');
    }
    const right = await browser.post('/auth/verify-email', { registration_id: data.registration_id, code });
    expect(right.error.code).toBe('OTP_EXPIRED');
  });

  test('a new code ends the old one (AUTH-03)', async () => {
    const email = app.newEmail();
    const browser = app.browser();
    const { data } = await browser.post('/auth/register', app.form(email));
    const first = await app.codeFor(email);
    const early = await browser.post('/auth/otp/send', { registration_id: data.registration_id });
    expect([early.status, early.error.code]).toEqual([429, 'OTP_COOLDOWN']);
    expect(Number(early.headers.get('retry-after'))).toBeGreaterThan(0);
    await pause(1100);
    const after = app.mail.messages.length;
    expect((await browser.post('/auth/otp/send', { registration_id: data.registration_id })).status).toBe(202);
    const second = await app.codeFor(email, /code/, after);
    if (first !== second) {
      const old = await browser.post('/auth/verify-email', { registration_id: data.registration_id, code: first });
      expect(old.error.code).toBe('OTP_INVALID');
    }
    const done = await browser.post('/auth/verify-email', { registration_id: data.registration_id, code: second });
    expect(done.status).toBe(200);
  });

  test('an address with an account gets the same answers and a different email (AUTH-06)', async () => {
    const owner = await app.person();
    await pause(1100);
    const fresh = await app.browser().post('/auth/register', app.form(app.newEmail()));
    const taken = await app.browser().post('/auth/register', app.form(owner.email));
    expect(taken.status).toBe(fresh.status);
    expect({ ...taken.data, registration_id: '' }).toEqual({ ...fresh.data, registration_id: '' });
    const mail = await app.mailTo(owner.email, /already/);
    expect(`${mail.subject}${mail.text}`).not.toMatch(/\d{6}/);
    const guess = await app
      .browser()
      .post('/auth/verify-email', { registration_id: taken.data.registration_id, code: '123456' });
    const other = await app
      .browser()
      .post('/auth/verify-email', { registration_id: fresh.data.registration_id, code: '123456' });
    expect(guess.error.code).toBe(other.error.code);
    expect(guess.error.message).toBe(other.error.message);
  });

  test('weak passwords, minors and old terms are refused before anything is sent', async () => {
    const browser = app.browser();
    for (const password of [
      'password1234',
      'P@ssword2024',
      '1234567890',
      'aaaaaaaaaaaa',
      'abcdefghijkl',
      'qwertyuiop12',
      'monkeymonkey',
      'P@ssw0rdP@ssw0rd!',
    ]) {
      const answer = await browser.post('/auth/register', { ...app.form(app.newEmail()), password });
      expect(answer.error.details).toEqual([{ field: 'password', issue: 'too_common' }]);
    }
    const email = app.newEmail();
    expect((await browser.post('/auth/register', { ...app.form(email), adult_confirmed: false })).status).toBe(400);
    expect(
      (await browser.post('/auth/register', { ...app.form(email), terms_version: '2020-01-01' })).error.details[0]
        .issue,
    ).toBe('outdated');
    expect((await browser.post('/auth/register', { ...app.form(email), email: { $gt: '' } })).status).toBe(400);
  });

  test('nothing readable is kept in Redis (AUTH-01, JOB-02)', async () => {
    const email = app.newEmail();
    await app.browser().post('/auth/register', app.form(email));
    const code = await app.codeFor(email);
    const keys = await app.redis.keys('*');
    const dump = [];
    for (const key of keys) {
      const type = await app.redis.type(key);
      if (type === 'string') dump.push(key, await app.redis.get(key));
      if (type === 'hash') dump.push(key, JSON.stringify(await app.redis.hgetall(key)));
    }
    const text = dump.join('\n');
    expect(text).not.toContain(email);
    expect(text).not.toContain(`"${code}"`);
    expect(text).not.toContain(PASSWORD);
  });
});

describe('signing in', () => {
  test('a wrong password and an unknown address answer the same', async () => {
    const { email } = await app.person();
    const known = await app.browser().post('/auth/login', { email, password: 'not the password' });
    const unknown = await app.browser().post('/auth/login', { email: app.newEmail(), password: 'not the password' });
    expect(known.status).toBe(401);
    expect({ ...known.error, request_id: '' }).toEqual({ ...unknown.error, request_id: '' });
  });

  test('five wrong passwords slow guessing down and never lock anybody out (AUTH-08)', async () => {
    const { email } = await app.person();
    const guess = (password = 'not the password') => app.browser().post('/auth/login', { email, password });
    for (let index = 0; index < 4; index += 1) expect((await guess()).error.details).toEqual([]);
    expect((await guess()).error.details).toEqual([{ field: 'password', issue: 'use_code' }]);
    await guess();
    const slowed = await guess(PASSWORD);
    expect([slowed.status, slowed.error.code]).toEqual([429, 'RATE_LIMITED']);
    await pause(1100);
    const after = app.mail.messages.length;
    await app.browser().post('/auth/otp/send', { email });
    const code = await app.codeFor(email, /sign-in/, after);
    expect((await app.browser().post('/auth/otp/verify', { email, code })).status).toBe(200);
    await pause(1100);
    expect((await guess(PASSWORD)).status).toBe(200);
  });

  test('many guesses at the same moment are slowed down as well', async () => {
    const { email } = await app.person();
    const guess = () => app.browser().post('/auth/login', { email, password: 'not the password' });
    const answers = await Promise.all(Array.from({ length: 20 }, guess));
    // Five, and the one that is let through each second.
    expect(answers.filter(({ status }) => status === 401).length).toBeLessThanOrEqual(8);
    expect(answers.filter(({ status }) => status === 429).length).toBeGreaterThanOrEqual(12);
  });

  test('a code works only for what it was sent for (AUTH-04)', async () => {
    const { email } = await app.person();
    await app.browser().post('/auth/otp/send', { email });
    const code = await app.codeFor(email, /sign-in/);
    const reset = await app.browser().post('/auth/password/reset', { email, code, password: 'another long phrase' });
    expect(reset.error.code).toBe('OTP_EXPIRED');
  });

  test('an unknown address gets the same answer and no email', async () => {
    const email = app.newEmail();
    const known = await app.browser().post('/auth/otp/send', { email: (await app.person()).email });
    const unknown = await app.browser().post('/auth/otp/send', { email });
    expect([unknown.status, unknown.data]).toEqual([known.status, known.data]);
    await pause(500);
    expect(app.mail.messages.some(({ to }) => to.includes(email))).toBe(false);
  });

  test('a reset signs out everywhere and tells the owner (AUTH-09)', async () => {
    const person = await app.person();
    await app.browser().post('/auth/password/forgot', { email: person.email });
    const code = await app.codeFor(person.email, /password code/);
    const weak = await app
      .browser()
      .post('/auth/password/reset', { email: person.email, code, password: 'password1234' });
    expect(weak.status).toBe(400);
    const password = 'a completely new phrase';
    expect((await app.browser().post('/auth/password/reset', { email: person.email, code, password })).status).toBe(
      200,
    );
    expect((await person.get('/users/me')).error.code).toBe('SESSION_EXPIRED');
    expect((await person.post('/auth/refresh')).error.code).toBe('SESSION_EXPIRED');
    expect((await app.browser().post('/auth/login', { email: person.email, password: PASSWORD })).status).toBe(401);
    expect((await app.browser().post('/auth/login', { email: person.email, password })).status).toBe(200);
    await app.mailTo(person.email, /password was changed/);
  });

  test('a new kind of device sends a notice, a known one does not', async () => {
    const { email } = await app.person();
    const login = (agent) => app.browser(agent).post('/auth/login', { email, password: PASSWORD });
    await login();
    await login(PHONE);
    const mail = await app.mailTo(email, /New sign-in/);
    expect(mail.text).toContain('Chrome on Android');
    expect(
      app.mail.messages.filter(({ to, subject }) => to.includes(email) && /New sign-in/.test(subject)),
    ).toHaveLength(1);
  });

  test('a suspended person cannot come in or stay', async () => {
    const person = await app.person();
    await users().updateOne({ email: person.email }, { $set: { status: 'suspended' } });
    expect((await person.get('/users/me')).status).toBe(403);
    expect((await app.browser().post('/auth/login', { email: person.email, password: PASSWORD })).error.code).toBe(
      'ACCOUNT_SUSPENDED',
    );
  });
});

describe('sessions', () => {
  test('where a session is: what our own CDN says, and otherwise nothing at all (PRD 19.3)', async () => {
    const list = async (headers) => {
      const { email } = await app.person();
      const device = app.browser();
      await device.post('/auth/login', { email, password: PASSWORD }, { headers });
      return (await device.get('/users/me/sessions')).data.find(({ current }) => current);
    };
    expect((await list({ 'cf-ipcountry': 'in' })).country).toBe('IN');
    for (const odd of ['XX', 'T1', '<b>', 'IND']) expect((await list({ 'cf-ipcountry': odd })).country).toBeNull();
    const plain = await list({});
    expect(plain.country).toBeNull();
    expect(JSON.stringify(plain)).not.toMatch(/127\.0|ip_prefix/);
  });

  test('two tabs refreshing together stay signed in with one session (AUTH-12)', async () => {
    const person = await app.person();
    const { cookie } = person.state;
    const answers = await Promise.all(
      Array.from({ length: 6 }, () =>
        app.browser().post('/auth/refresh', {}, { headers: { cookie: `tarq_refresh=${cookie}` } }),
      ),
    );
    expect(answers.map(({ status }) => status)).toEqual(Array(6).fill(200));
    expect(answers.filter(({ setCookie }) => setCookie)).toHaveLength(1);
    expect((await person.get('/users/me/sessions')).data).toHaveLength(1);
  });

  test('an old token ends the sign-in and warns the owner (AUTH-11)', async () => {
    const person = await app.person();
    const stolen = person.state.cookie;
    expect((await person.post('/auth/refresh')).status).toBe(200);
    expect((await person.post('/auth/refresh')).status).toBe(200);
    const thief = await app.browser().post('/auth/refresh', {}, { headers: { cookie: `tarq_refresh=${stolen}` } });
    expect(thief.error.code).toBe('SESSION_EXPIRED');
    expect((await person.post('/auth/refresh')).error.code).toBe('SESSION_EXPIRED');
    expect((await person.get('/users/me')).status).toBe(401);
    await app.mailTo(person.email, /signed out one of your/);
  });

  test('the previous token stops working after the grace time', async () => {
    const person = await app.person();
    const previous = person.state.cookie;
    await person.post('/auth/refresh');
    await app.db
      .collection('refresh_sessions')
      .updateOne(
        { user_id: (await users().findOne({ email: person.email }))._id },
        { $set: { rotated_at: new Date(Date.now() - 11_000) } },
      );
    const late = await app.browser().post('/auth/refresh', {}, { headers: { cookie: `tarq_refresh=${previous}` } });
    expect(late.status).toBe(401);
  });

  test('a made-up token ends nobody', async () => {
    const person = await app.person();
    const [family] = person.state.cookie.split('.');
    const fake = `${family}.${'a'.repeat(43)}.${'0'.repeat(32)}`;
    expect(
      (await app.browser().post('/auth/refresh', {}, { headers: { cookie: `tarq_refresh=${fake}` } })).status,
    ).toBe(401);
    expect((await person.get('/users/me')).status).toBe(200);
  });

  test('sign out everywhere works at once on other devices (AUTH-13)', async () => {
    const person = await app.person();
    const phone = app.browser(PHONE);
    await phone.post('/auth/login', { email: person.email, password: PASSWORD });
    const { data } = await person.get('/users/me/sessions');
    assertContract('user-sessions', data);
    expect(data.map(({ device }) => device).sort()).toEqual(['Chrome on Android', 'Chrome on Windows']);
    expect((await person.post('/auth/logout-all')).status).toBe(200);
    expect((await phone.get('/users/me')).status).toBe(401);
    expect((await phone.post('/auth/refresh')).status).toBe(401);
  });

  test("somebody else's session cannot be seen or ended", async () => {
    const [mine, other] = [await app.person(), await app.person()];
    const [{ id }] = (await other.get('/users/me/sessions')).data;
    expect((await mine.del(`/users/me/sessions/${id}`)).status).toBe(404);
    expect((await mine.del('/users/me/sessions/not-an-id')).status).toBe(404);
    expect((await other.get('/users/me')).status).toBe(200);
    expect((await other.del(`/users/me/sessions/${id}`)).status).toBe(200);
    expect((await other.get('/users/me')).status).toBe(401);
  });

  test('cookie routes refuse other sites (SEC-02)', async () => {
    const person = await app.person();
    for (const headers of [{ origin: 'https://evil.example' }, { 'x-tarq-client': '' }]) {
      const answer = await person.post('/auth/refresh', {}, { headers });
      expect([answer.status, answer.error.code]).toEqual([403, 'ORIGIN_NOT_ALLOWED']);
    }
    expect((await person.post('/auth/refresh')).status).toBe(200);
  });

  test('access tokens cannot be changed or made by others', async () => {
    const person = await app.person();
    const [head, body] = person.state.token.split('.');
    const none = Buffer.from('{"alg":"none","typ":"at+jwt"}').toString('base64url');
    for (const token of [`${none}.${body}.`, `${head}.${body}.AAAA`, 'x', '']) {
      const { status, error } = await app.browser().get('/users/me', { headers: { authorization: `Bearer ${token}` } });
      expect([status, error.code]).toEqual([401, 'UNAUTHENTICATED']);
    }
  });
});
