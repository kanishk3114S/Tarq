import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { API_ORIGIN, CONTROL_PORT, MAIL_PORT, WEB_ORIGIN } from '../ports.mjs';
import { expect } from './test.js';

const limits = JSON.parse(readFileSync(new URL('../../config/limits.json', import.meta.url), 'utf8'));

const control = async (path) => {
  const response = await fetch(`http://127.0.0.1:${CONTROL_PORT}${path}`, { method: 'POST' });
  if (!response.ok) throw new Error(`Control server answered ${response.status}`);
  return response.status === 204 ? null : response.json();
};
export const expireCodes = (email) => control(`/expire-codes?email=${encodeURIComponent(email)}`);
export const makeEditor = ({ email }) => control(`/make-editor?email=${encodeURIComponent(email)}`);
export const makeAdmin = ({ email }) => control(`/make-admin?email=${encodeURIComponent(email)}`);
export const failJob = (id) => control(`/fail-job?id=${encodeURIComponent(id)}`);
export const giveVoice = ({ email }) => control(`/give-voice?email=${encodeURIComponent(email)}`);
export const forgetMemory = ({ email }) => control(`/forget-memory?email=${encodeURIComponent(email)}`);
export const usageOf = async ({ email }) => (await control(`/usage?email=${encodeURIComponent(email)}`)).purposes;
export const isStored = async (key) => (await control(`/stored?key=${encodeURIComponent(key)}`)).stored;
export const runDebate = ({ email }) => control(`/run-debate?email=${encodeURIComponent(email)}`);

export const addPractice = ({ email }) => control(`/add-practice?email=${encodeURIComponent(email)}`);
export const addMissing = ({ email }) => control(`/add-missing?email=${encodeURIComponent(email)}`);
export const addSpeech = ({ email }) => control(`/add-speech?email=${encodeURIComponent(email)}`);
export const unsubscribeToken = async ({ email }) =>
  (await control(`/unsubscribe-token?email=${encodeURIComponent(email)}`)).token;

export const endGrace = (email) => control(`/end-grace?email=${encodeURIComponent(email)}`);
export const marksOf = async (email) => (await control(`/marks?email=${encodeURIComponent(email)}`)).marks;
export const leftovers = async (marks) =>
  (await control(`/leftovers?marks=${encodeURIComponent(JSON.stringify(marks))}`)).found;

/** Somebody nobody else in this run is. The password is only for this test stack. */
export const newPerson = (name = 'Asha Rao') => ({
  name,
  email: `person-${randomUUID().slice(0, 8)}@example.test`,
  password: `river ${randomUUID().slice(0, 13)}`,
});

export const mailTo = async (email) => {
  const messages = await (await fetch(`http://127.0.0.1:${MAIL_PORT}/messages`)).json();
  return messages.filter(({ to }) => JSON.stringify(to).includes(email));
};
/** The newest code sent to this address, once there are `count` of them. */
export async function codeFor(email, count = 1) {
  const codes = async () => (await mailTo(email)).flatMap(({ text }) => /\b(\d{6})\b/.exec(text)?.[1] ?? []);
  await expect.poll(async () => (await codes()).length, { timeout: 15_000 }).toBeGreaterThanOrEqual(count);
  return (await codes()).at(-1);
}

const headers = { origin: WEB_ORIGIN, 'x-tarq-client': 'web' };
export const post = (page, path, data, extra = {}) =>
  page.request.post(`${API_ORIGIN}/api/v1${path}`, { data, headers: { ...headers, ...extra } });

/** Lets the next page load ask the server who this is, as it does for anyone who signed in here before. */
const remember = (page) =>
  page.addInitScript(() => {
    if (window.sessionStorage.getItem('seeded')) return;
    window.sessionStorage.setItem('seeded', 'yes');
    window.localStorage.setItem('tarq:has-session', 'yes');
  });

/** Registers without the screens, for tests about something else. This browser is signed in afterwards. */
export async function signUp(page, { person = newPerson(), onboarded = true } = {}) {
  const registered = await post(page, '/auth/register', {
    ...person,
    adult_confirmed: true,
    terms_version: limits.account.terms_version,
    privacy_version: limits.account.privacy_version,
  });
  expect(registered.status()).toBe(202);
  const { data } = await registered.json();
  const verified = await post(page, '/auth/verify-email', {
    registration_id: data.registration_id,
    code: await codeFor(person.email),
  });
  expect(verified.status()).toBe(200);
  const token = (await verified.json()).data.access_token;
  const authorization = { authorization: `Bearer ${token}` };
  if (onboarded) {
    const response = await page.request.patch(`${API_ORIGIN}/api/v1/users/me/onboarding`, {
      data: { status: 'skipped', step: 0 },
      headers: { ...headers, ...authorization },
    });
    expect(response.status()).toBe(200);
  }
  await remember(page);
  return { ...person, token };
}

/** Every screen of the admin console that needs no id. */
export const ADMIN_PATHS = [
  'topics',
  'topics/new',
  'daily',
  'users',
  'reviews',
  'jobs',
  'spend',
  'switches',
  'evaluator',
].map((area) => `/admin/${area}`);
/** An admin who has entered the code from the email. The session cookie of this page is open from then on. */
export async function signUpAdmin(page) {
  const person = await signUp(page);
  await makeAdmin(person);
  await act(page, person, '/admin/step-up');
  await act(page, person, '/admin/step-up', { code: await codeFor(person.email, 2) });
  return person;
}
export async function signIn(page, person) {
  const response = await post(page, '/auth/login', { email: person.email, password: person.password });
  expect(response.status()).toBe(200);
  await remember(page);
  return (await response.json()).data.access_token;
}

const authorized = ({ token }, extra = {}) => ({ headers: { ...headers, authorization: `Bearer ${token}`, ...extra } });
/** A saved setup, made without the screen. @returns {Promise<any>} */
export async function makeDebate(page, person, changes = {}) {
  const picked = await page.request.get(`${API_ORIGIN}/api/v1/topics/random?difficulty=beginner`, authorized(person));
  expect(picked.status()).toBe(200);
  const response = await page.request.post(`${API_ORIGIN}/api/v1/debates`, {
    ...authorized(person, { 'idempotency-key': randomUUID() }),
    data: {
      mode: 'solo',
      topic: { topic_id: (await picked.json()).data.id },
      user_position: 'for',
      difficulty: 'beginner',
      language: 'en',
      input_mode: 'voice',
      keep_audio: false,
      config: { length_minutes: 3 },
      ...changes,
    },
  });
  expect(response.status()).toBe(201);
  return (await response.json()).data;
}

/** One POST as this person. @returns {Promise<any>} */
export async function act(page, person, path, data = {}) {
  const response = await page.request.post(`${API_ORIGIN}/api/v1${path}`, {
    ...authorized(person, { 'idempotency-key': randomUUID() }),
    data,
  });
  expect(response.ok(), `${path}: ${await response.text()}`).toBe(true);
  return (await response.json()).data;
}
const WRITTEN = [
  'Schools should start later in the morning because teenagers fall asleep later than adults do.',
  'For example, in my own class the first lesson is the one where nobody answers and half of us are still half asleep.',
  'Some people say that parents must go to work early, but older students can travel alone, so that cost is small.',
  'In the end a later start costs little and gives every student one more hour in which they can really learn.',
  'A rule like this also has to be fair, and it is, because it helps those who live far away the most.',
  'If a school worries about sports in the afternoon, it can shorten the longest break by a few minutes each day.',
].join(' ');
/** A written SOLO from start to report, without the screens and with nobody waiting for it. */
export async function practise(page, person, changes = {}) {
  const debate = await makeDebate(page, person, { input_mode: 'text', config: { length_minutes: 1 }, ...changes });
  await act(page, person, `/debates/${debate.id}/start`, { version: debate.version });
  await act(page, person, `/debates/${debate.id}/turns`, { input_type: 'text', content: WRITTEN });
  await act(page, person, `/debates/${debate.id}/evaluation`, { transcript_checked: true });
  const status = async () => {
    const answer = await page.request.get(`${API_ORIGIN}/api/v1/debates/${debate.id}`, authorized(person));
    return (await answer.json()).data.status;
  };
  await expect.poll(status, { timeout: 25_000 }).toBe('completed');
  return debate;
}
