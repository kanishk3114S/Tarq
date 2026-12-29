import { describe, expect, test } from 'vitest';
import { hmac, open, seal } from '../src/platform/crypto.js';
import { deviceName, ipPrefix } from '../src/modules/auth/device.js';
import { renderEmail, templateNames } from '../src/modules/email/templates.js';
import { createMailer } from '../src/modules/email/service.js';
import { silent } from './helpers.js';

const secret = 'a-test-secret-of-more-than-32-characters';
const at = '2026-12-28T10:00:00.000Z';
const data = {
  purpose: 'login',
  code: '012345',
  hours: 72,
  minutes: 5,
  at,
  device: '<b>Chrome</b> on Windows',
  signInUrl: 'https://tarq.example/login',
  url: 'https://tarq.example/app',
  debate_id: 'dbt_1',
  count: 3,
  stop: 'https://tarq.example/unsubscribe#token',
  ...{ alert: 'token_reuse', state: 'open', value: 7, over: 4, unit: 'count', urgency: 'now' },
};

describe('email', () => {
  test('a code email has the code, the purpose, the time it lasts and no link (AUTH-05)', () => {
    for (const purpose of ['register', 'login', 'reset_password', 'change_email', 'delete_account', 'admin_step_up']) {
      const { subject, text, html } = renderEmail({ template: 'code', data: { ...data, purpose } });
      expect(subject).toMatch(/^012345 is your TARQ/);
      for (const body of [text, html]) {
        expect(body).toContain('012345');
        expect(body).toContain('5 minutes');
        expect(body).toContain('ignore this email');
        expect(body).not.toMatch(/https?:|<a /);
      }
    }
  });
  test('every template has a subject, plain text and HTML, and escapes what it is given', () => {
    for (const template of templateNames) {
      const { subject, text, html } = renderEmail({ template, data });
      expect(subject.length).toBeGreaterThan(10);
      expect(text).not.toMatch(/undefined|Invalid/);
      expect(html).not.toMatch(/undefined|Invalid|<b>/);
    }
    expect(() => renderEmail({ template: 'constructor', data })).toThrow(TypeError);
  });
  test('sealed values cannot be read, changed or opened with another key (JOB-02)', () => {
    const sealed = seal({ to: 'asha@example.com', code: '012345' }, secret);
    expect(Buffer.from(sealed, 'base64url').toString('latin1')).not.toMatch(/asha|012345/);
    expect(open(sealed, secret).code).toBe('012345');
    expect(seal({ a: 1 }, secret)).not.toBe(seal({ a: 1 }, secret));
    // The middle, because the last letters of a sealed value hold bits that mean nothing.
    const middle = Math.floor(sealed.length / 2);
    const other = sealed[middle] === 'A' ? 'B' : 'A';
    expect(() => open(`${sealed.slice(0, middle)}${other}${sealed.slice(middle + 1)}`, secret)).toThrow();
    expect(() => open(sealed, `${secret}x`)).toThrow();
    expect(hmac(secret, 'a', 'bc')).not.toBe(hmac(secret, 'ab', 'c'));
  });
  test('an expired code is not sent, and a job nobody can open is not tried again', async () => {
    const sent = [];
    const jobs = [];
    const counted = [];
    const mailer = createMailer({
      queues: { email: { add: async (_name, payload) => jobs.push(payload) } },
      outbox: {},
      transport: { send: async (message) => sent.push(message) },
      secret,
      signals: { note: (name) => counted.push(name) },
      logger: silent,
    });
    const message = { to: 'asha@example.com', template: 'code', data };
    await mailer.sendCode({ ...message, expiresAt: new Date(Date.now() - 1) }, 'req_test');
    await mailer.sendCode({ ...message, template: 'none' }, 'req_test');
    await mailer.sendCode({ ...message, expiresAt: new Date(Date.now() + 5000) }, 'req_test');
    for (const job of jobs) await mailer.deliver(job);
    expect(sent).toHaveLength(1);
    expect(counted).toEqual(['codes_sent']);
    expect(sent[0].messageId).toMatch(/^<eml_[0-9a-f]{32}@tarq>$/);
    await expect(mailer.deliver({ ...jobs[0], sealed: 'A'.repeat(60) })).rejects.toMatchObject({
      name: 'UnrecoverableError',
    });
  });
});

test('devices and networks are kept only roughly', () => {
  expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18) Version/18 Mobile Safari/604')).toBe('Safari on iPhone');
  expect(deviceName('Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537 Edg/140')).toBe('Edge on Windows');
  expect(deviceName(undefined)).toBe('A browser');
  expect(deviceName('<script>alert(1)</script>')).toBe('A browser');
  expect(ipPrefix('::ffff:203.0.113.77')).toBe('203.0.113.0/24');
  expect(ipPrefix('2001:db8:85a3:1:2:3:4:5')).toBe('2001:db8:85a3::/48');
  expect(ipPrefix('::1')).toBeNull();
});
