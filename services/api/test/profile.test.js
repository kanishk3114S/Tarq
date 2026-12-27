import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { assertContract } from '../src/platform/contracts.js';
import { until } from './helpers.js';
import { PASSWORD, PHONE, startAccounts } from './people.js';

let app;
beforeAll(async () => {
  app = await startAccounts(10, { limits: { otp_cooldown_seconds: 1, otp_per_ip_hour: 10_000 } });
});
afterAll(() => app?.stop());
const byEmail = (email) => app.db.collection('users').findOne({ email });
const aged = (person) =>
  app.db
    .collection('refresh_sessions')
    .updateMany({}, { $set: { authenticated_at: new Date(Date.now() - 11 * 60_000) } })
    .then(() => person);
const picture = (format = 'jpeg', size = 600) =>
  sharp({ create: { width: size, height: size / 2, channels: 3, background: '#3366aa' } })
    .withExif({ IFD0: { Copyright: 'secret-place' } })
    .toFormat(format)
    .toBuffer();
const put = (person, raw, type = 'image/jpeg') =>
  person.send('PUT', '/users/me/avatar', undefined, { raw, headers: { 'content-type': type } });

describe('profile', () => {
  test('shows the person themself and nothing private', async () => {
    const person = await app.person();
    const { data } = await person.get('/users/me');
    assertContract('user-profile', data);
    expect(data.username).toMatch(/^speaker_[a-z0-9]{7}$/);
    expect(JSON.stringify(data)).not.toMatch(/argon2|password|hash/);
    expect((await app.browser().get('/users/me')).error.code).toBe('UNAUTHENTICATED');
  });

  test('usernames are unique, reserved ones are refused, and one change lasts 30 days (PROF-01)', async () => {
    const [one, two] = [await app.person(), await app.person()];
    expect((await one.patch('/users/me', { username: 'Admin' })).error.code).toBe('USERNAME_TAKEN');
    expect((await one.patch('/users/me', { username: 'tarq_help' })).status).toBe(409);
    const both = await Promise.all([one, two].map((person) => person.patch('/users/me', { username: 'Asha_1' })));
    expect(both.map(({ status }) => status).sort()).toEqual([200, 409]);
    const winner = both[0].status === 200 ? one : two;
    expect((await winner.get('/users/me')).data.username).toBe('asha_1');
    const again = await winner.patch('/users/me', { username: 'asha_2' });
    expect(again.error.details).toEqual([{ field: 'username', issue: 'too_soon' }]);
    expect((await winner.get('/users/me')).data.username_changeable_at).not.toBeNull();
  });

  test('refuses fields that are not theirs to set', async () => {
    const person = await app.person();
    for (const body of [
      { role: 'admin' },
      { status: 'active' },
      { email: 'x@y.co' },
      { bio: { $gt: '' } },
      { country: 'QQ' },
      { timezone: 'Mars/Base' },
    ])
      expect((await person.patch('/users/me', body)).status).toBe(400);
    expect((await byEmail(person.email)).role).toBe('user');
    expect(
      (await person.patch('/users/me', { country: 'IN', timezone: 'Asia/Kolkata', bio: 'मैं बहस करती हूँ' })).data,
    ).toMatchObject({ country: 'IN' });
  });

  test('onboarding saves every step, can be skipped, and recommends one debate (ONB-01, ONB-02)', async () => {
    const person = await app.person();
    const step = (body) => person.patch('/users/me/onboarding', body);
    expect((await step({ status: 'in_progress', step: 1, display_name: 'Asha' })).data.onboarding).toMatchObject({
      status: 'in_progress',
      step: 1,
    });
    expect(
      (await step({ status: 'in_progress', step: 3, goals: ['group_discussions'] })).data.onboarding.recommendation,
    ).toMatchObject({ mode: 'group', rounds: 3 });
    const { data } = await step({
      status: 'completed',
      step: 4,
      goals: ['interviews'],
      experience_level: 'new',
      difficulty: 'beginner',
    });
    expect(data.display_name).toBe('Asha');
    expect(data.onboarding).toEqual({
      status: 'completed',
      step: 4,
      recommendation: { mode: 'solo', minutes: 2, rounds: null, difficulty: 'beginner', language: 'en' },
    });
    const other = await app.person();
    expect(
      (await other.patch('/users/me/onboarding', { status: 'skipped', step: 0 })).data.onboarding.recommendation,
    ).toMatchObject({ mode: 'duo', rounds: 3 });
  });
});

describe('settings', () => {
  test('change one switch without touching the rest, and record consent (SET-04)', async () => {
    const person = await app.person();
    assertContract('user-settings', (await person.get('/users/me/settings')).data);
    await Promise.all([
      person.patch('/users/me/settings', { audio: { volume: 0.4 } }),
      person.patch('/users/me/settings', { accessibility: { larger_text: true } }),
      person.patch('/users/me/settings', { privacy: { improvement: true } }),
    ]);
    const { data } = await person.get('/users/me/settings');
    expect(data).toMatchObject({
      audio: { volume: 0.4, autoplay: true },
      accessibility: { larger_text: true },
      privacy: { improvement: true, keep_audio: false },
    });
    await person.patch('/users/me/settings', { privacy: { improvement: true } });
    await person.patch('/users/me/settings', { privacy: { improvement: false } });
    const { _id } = await byEmail(person.email);
    const rows = await app.db
      .collection('consents')
      .find({ user_id: _id, source: 'settings' })
      .sort({ created_at: 1 })
      .toArray();
    expect(rows.map(({ purpose, granted }) => [purpose, granted])).toEqual([
      ['improvement', true],
      ['improvement', false],
    ]);
    expect((await person.patch('/users/me/settings', { debate: { voice: 'ghost' } })).status).toBe(400);
  });

  test('consent rows cannot be changed', async () => {
    const Consent = app.db.model('Consent');
    await expect(Consent.updateMany({}, { granted: true })).rejects.toThrow(/only ever added/);
    await expect(Consent.findOneAndUpdate({}, { granted: true })).rejects.toThrow(/only ever added/);
  });
});

describe('avatar', () => {
  test('is drawn again in two sizes without its hidden data (PROF-02)', async () => {
    const person = await app.person();
    const original = await picture();
    expect(original.includes('secret-place')).toBe(true);
    expect((await put(person, original)).data.has_avatar).toBe(true);
    for (const size of [256, 64]) {
      const { response } = await fetchBytes(person, size);
      const bytes = Buffer.from(await response.arrayBuffer());
      const meta = await sharp(bytes).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: size, height: size });
      expect(meta.exif).toBeUndefined();
      expect(bytes.includes('secret-place')).toBe(false);
    }
    const before = Array.from(app.storage.objects.keys()).filter((key) => key.includes(person.id));
    await put(person, await picture('png'), 'image/png');
    const after = Array.from(app.storage.objects.keys()).filter((key) => key.includes(person.id));
    expect(after).toHaveLength(2);
    expect(after).not.toEqual(before);
    expect((await person.del('/users/me/avatar')).data.has_avatar).toBe(false);
    expect((await person.get('/users/me/avatar')).status).toBe(404);
  });
  const fetchBytes = async (person, size) => ({
    response: await fetch(`${app.base}/users/me/avatar?size=${size}`, {
      headers: { authorization: `Bearer ${person.state.token}` },
    }),
  });

  test('refuses SVG, broken files, other formats and big files', async () => {
    const person = await app.person();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>1</script></svg>');
    expect((await put(person, svg, 'image/svg+xml')).status).toBe(400);
    expect((await put(person, svg, 'image/png')).status).toBe(400);
    expect((await put(person, Buffer.from('not a picture'))).status).toBe(400);
    expect((await put(person, await picture('gif'), 'image/png')).status).toBe(400);
    expect((await put(person, (await picture()).subarray(0, 400))).status).toBe(400);
    const big = await put(person, Buffer.alloc(5 * 1024 * 1024 + 1));
    expect([big.status, big.error.code]).toEqual([413, 'FILE_TOO_LARGE']);
  });
});

describe('sensitive changes', () => {
  test('need a sign-in from the last ten minutes (AUTH-15)', async () => {
    const person = await aged(await app.person());
    const calls = [
      person.post('/users/me/password', { password: 'another long phrase' }),
      person.post('/users/me/email', { email: app.newEmail() }),
      person.post('/users/me/deletion'),
    ];
    for (const { status, error } of await Promise.all(calls))
      expect([status, error.code]).toEqual([401, 'RECENT_AUTH_REQUIRED']);
    await person.post('/auth/login', { email: person.email, password: PASSWORD });
    expect((await person.get('/users/me/sessions')).data).toHaveLength(1);
    expect((await person.post('/users/me/password', { password: 'another long phrase' })).status).toBe(200);
  });

  test('a new password ends other sessions and keeps this one', async () => {
    const person = await app.person();
    const phone = app.browser(PHONE);
    await phone.post('/auth/login', { email: person.email, password: PASSWORD });
    expect((await person.post('/users/me/password', { password: 'another long phrase' })).status).toBe(200);
    expect((await person.get('/users/me')).status).toBe(200);
    expect((await phone.get('/users/me')).status).toBe(401);
    await app.mailTo(person.email, /password was changed/);
  });

  test('a new email needs the code sent to it, and the old address is told', async () => {
    const [person, other] = [await app.person(), await app.person()];
    const email = app.newEmail();
    const free = await person.post('/users/me/email', { email });
    const taken = await person.post('/users/me/email', { email: other.email });
    expect([taken.status, taken.data]).toEqual([free.status, free.data]);
    const code = await app.codeFor(email, /email code/);
    expect((await other.post('/users/me/email/verify', { email: other.email, code })).status).toBe(401);
    expect((await person.post('/users/me/email/verify', { email, code })).data.email).toBe(email);
    await app.mailTo(person.email, /address was changed/);
    expect((await app.browser().post('/auth/login', { email: person.email, password: PASSWORD })).status).toBe(401);
    expect((await app.browser().post('/auth/login', { email, password: PASSWORD })).status).toBe(200);
  });
});

describe('deletion', () => {
  const schedule = async (person) => {
    expect((await person.post('/users/me/deletion')).status).toBe(202);
    const code = await app.codeFor(person.email, /deletion code/);
    const answer = await person.post('/users/me/deletion', { code });
    assertContract('user-deletion', answer.data);
    return answer.data;
  };

  test('waits seven days, and signing in cancels it', async () => {
    const person = await app.person();
    const { scheduled_for: at } = await schedule(person);
    expect(new Date(at) - Date.now()).toBeGreaterThan(6.99 * 86_400_000);
    expect((await person.get('/users/me')).status).toBe(401);
    expect((await byEmail(person.email)).status).toBe('deleting');
    expect((await app.browser().post('/auth/login', { email: person.email, password: 'wrong password' })).status).toBe(
      401,
    );
    expect((await byEmail(person.email)).status).toBe('deleting');
    expect((await app.browser().post('/auth/login', { email: person.email, password: PASSWORD })).status).toBe(200);
    expect((await byEmail(person.email)).status).toBe('active');
    expect(await app.db.collection('data_requests').countDocuments({ status: 'scheduled' })).toBe(0);
  });

  test('leaves nothing behind in any collection or in storage, and can resume after a crash (PRD 53.5)', async () => {
    const person = await app.person();
    await put(person, await picture());
    await person.patch('/users/me/settings', { privacy: { improvement: true } });
    await person.patch('/users/me', { bio: 'find-me-everywhere' });
    const { _id: id } = await byEmail(person.email);
    await schedule(person);
    await app.mailTo(person.email, /will be deleted/);
    await app.db
      .collection('data_requests')
      .updateOne({ user_id: id }, { $set: { run_after: new Date(0), status: 'running' } });
    // As if a worker had died after the first step.
    await app.db.collection('consents').deleteMany({ user_id: id });
    await app.worker.container.account.queueDueDeletions('req_test_deletion_0001');
    await app.worker.container.account.queueDueDeletions('req_test_deletion_0002');
    await app.mailTo(person.email, /is deleted/);
    const leftovers = [];
    for (const { name } of await app.db.db.listCollections().toArray()) {
      for (const row of await app.db.collection(name).find().toArray()) {
        const text = JSON.stringify(row);
        if (text.includes(String(id)) || text.includes(person.email) || text.includes('find-me-everywhere'))
          leftovers.push([name, text]);
      }
    }
    expect(leftovers).toEqual([]);
    expect(Array.from(app.storage.objects.keys()).filter((key) => key.includes(String(id)))).toEqual([]);
    expect(
      app.mail.messages.filter(({ to, subject }) => to.includes(person.email) && /is deleted/.test(subject)),
    ).toHaveLength(1);
    await until(async () => (await app.db.collection('data_requests').countDocuments({ status: 'completed' })) === 1);
    expect((await app.browser().post('/auth/login', { email: person.email, password: PASSWORD })).status).toBe(401);
  });
});
