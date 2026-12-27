import { randomInt } from 'node:crypto';
import { hmac } from '../../platform/crypto.js';
import { AppError } from '../../platform/errors.js';
import { redisScript } from '../../platform/scripts.js';

const HOUR_MS = 60 * 60 * 1000;

/** @typedef {'register' | 'login' | 'reset_password' | 'change_email' | 'delete_account' | 'admin_step_up'} Purpose */

// KEYS: code, cooldown, per email, per address. Returns {reason, wait in ms}: 0 stored, 1 cooldown, 2 hourly limit.
const issueScript = redisScript(`
local wait = redis.call('PTTL', KEYS[2])
if wait > 0 then return {1, wait} end
for i = 3, 4 do
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= tonumber(ARGV[i + 1]) then return {2, redis.call('PTTL', KEYS[i])} end
end
for i = 3, 4 do
  if redis.call('INCR', KEYS[i]) == 1 then redis.call('PEXPIRE', KEYS[i], ARGV[6]) end
end
redis.call('SET', KEYS[2], '1', 'PX', ARGV[3])
redis.call('DEL', KEYS[1])
redis.call('HSET', KEYS[1], 'digest', ARGV[1], 'tries', '0')
redis.call('PEXPIRE', KEYS[1], ARGV[2])
return {0, 0}`);

// AUTH-02. Compare, count and delete are one step, so of two equal requests only one can win.
const verifyScript = redisScript(`
local digest = redis.call('HGET', KEYS[1], 'digest')
if not digest then return 'expired' end
if digest == ARGV[1] then redis.call('DEL', KEYS[1]) return 'ok' end
if redis.call('HINCRBY', KEYS[1], 'tries', 1) >= tonumber(ARGV[2]) then redis.call('DEL', KEYS[1]) end
return 'invalid'`);

const seconds = (ms) => Math.max(1, Math.ceil(ms / 1000));

/**
 * One-time codes (PRD 18.2). Redis holds an HMAC with a secret pepper, never the code (AUTH-01).
 * @param {{redis: import('ioredis').Redis, pepper: string, limits: any}} dependencies
 */
export function createOtp({ redis, pepper, limits }) {
  const subject = (email) => hmac(pepper, 'subject', email);
  const keyFor = (purpose, email) => `otp:code:${purpose}:${subject(email)}`;
  const digest = (purpose, email, code) => hmac(pepper, 'code', purpose, email, code);

  return {
    /**
     * Make a new code, which ends the old one (AUTH-03).
     * @param {{purpose: Purpose, email: string, ip: string}} request
     * @returns {Promise<{code: string, expiresAt: Date}>}
     */
    async issue({ purpose, email, ip }) {
      const code = String(randomInt(1_000_000)).padStart(6, '0');
      const lifetime = limits.otp_seconds * 1000;
      const [reason, wait] = await issueScript(
        redis,
        [
          keyFor(purpose, email),
          `otp:wait:${purpose}:${subject(email)}`,
          `otp:email:${subject(email)}`,
          `otp:ip:${hmac(pepper, 'ip', ip)}`,
        ],
        [
          digest(purpose, email, code),
          lifetime,
          limits.otp_cooldown_seconds * 1000,
          limits.otp_per_email_hour,
          limits.otp_per_ip_hour,
          HOUR_MS,
        ],
      );
      if (reason === 1) {
        throw new AppError('OTP_COOLDOWN', 'Wait a moment before asking for another code.', {
          retryable: true,
          retryAfter: seconds(wait),
        });
      }
      if (reason === 2) {
        throw new AppError('RATE_LIMITED', 'Too many codes were requested. Try again later.', {
          retryable: true,
          retryAfter: seconds(wait),
        });
      }
      return { code, expiresAt: new Date(Date.now() + lifetime) };
    },

    /** Is there a code that still works? @param {Purpose} purpose @param {string} email */
    isWaiting: async (purpose, email) => (await redis.exists(keyFor(purpose, email))) === 1,

    /** Use up a code, or throw. @param {{purpose: Purpose, email: string, code: string}} request */
    async verify({ purpose, email, code }) {
      const outcome = await verifyScript(
        redis,
        [keyFor(purpose, email)],
        [digest(purpose, email, code), limits.otp_attempts],
      );
      if (outcome === 'expired') {
        throw new AppError('OTP_EXPIRED', 'That code has run out. Ask for a new one.');
      }
      if (outcome !== 'ok') throw new AppError('OTP_INVALID', "That code isn't right. Check the newest email.");
    },
  };
}
