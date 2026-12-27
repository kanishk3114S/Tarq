import { afterAll, beforeAll, expect, test } from 'vitest';
import { Redis } from 'ioredis';
import { createOtp } from '../src/modules/otp/service.js';
import { createContext } from './helpers.js';

const base = {
  otp_seconds: 300,
  otp_attempts: 5,
  otp_cooldown_seconds: 60,
  otp_per_email_hour: 5,
  otp_per_ip_hour: 20,
};
let redis;
const make = (limits) => createOtp({ redis, pepper: 'test-pepper', limits: { ...base, ...limits } });
beforeAll(async () => {
  redis = new Redis((await createContext(11)).config.redisUrl);
});
afterAll(() => redis?.quit());
const request = (email, ip = '10.0.0.1', purpose = 'login') => ({ purpose, email, ip });
const clearCooldown = async () => {
  const keys = await redis.keys('otp:wait:*');
  if (keys.length) await redis.del(keys);
};

test('sixty seconds between codes, five an hour for one address, whatever they are for (AUTH-03)', async () => {
  const otp = make();
  await otp.issue(request('a@example.com'));
  await expect(otp.issue(request('a@example.com'))).rejects.toMatchObject({ code: 'OTP_COOLDOWN', retryAfter: 60 });
  for (const purpose of ['reset_password', 'change_email', 'delete_account', 'register'])
    await otp.issue(request('a@example.com', '10.0.0.1', purpose));
  await clearCooldown();
  const refused = await otp.issue(request('a@example.com')).catch((error) => error);
  expect(refused).toMatchObject({ code: 'RATE_LIMITED', status: 429 });
  expect(refused.retryAfter).toBeGreaterThan(3500);
  await otp.issue(request('b@example.com'));
});

test('twenty an hour from one place', async () => {
  const otp = make();
  for (let index = 0; index < 20; index += 1) await otp.issue(request(`many${index}@example.com`, '10.0.0.2'));
  await expect(otp.issue(request('one-more@example.com', '10.0.0.2'))).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  await otp.issue(request('one-more@example.com', '10.0.0.3'));
});

test('a code runs out, and of thirty equal requests one wins (AUTH-01, AUTH-02)', async () => {
  const short = make({ otp_seconds: 0.05 });
  const { code: old } = await short.issue(request('c@example.com', '10.0.0.4'));
  await new Promise((resolve) => setTimeout(resolve, 80));
  await expect(short.verify({ purpose: 'login', email: 'c@example.com', code: old })).rejects.toMatchObject({
    code: 'OTP_EXPIRED',
  });
  await clearCooldown();
  const otp = make();
  const { code } = await otp.issue(request('c@example.com', '10.0.0.4'));
  const results = await Promise.allSettled(
    Array.from({ length: 30 }, () => otp.verify({ purpose: 'login', email: 'c@example.com', code })),
  );
  expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
});
