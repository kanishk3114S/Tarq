import { hmac } from '../../platform/crypto.js';
import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { redisScript } from '../../platform/scripts.js';
import { assertGoodPassword, checkPassword, hashPassword } from './passwords.js';

const wrong = (details = []) => new AppError('INVALID_CREDENTIALS', 'Email or password is incorrect.', { details });
const USE_CODE = [{ field: 'password', issue: 'use_code' }];

const countScript = redisScript(`
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
return count`);

/**
 * Password and code sign-in, and password reset (PRD 18.3).
 * After five wrong passwords an account accepts one try every half minute, right or wrong. Nobody is locked out: a
 * code always works (AUTH-08). Counting is by address typed, whether or not it has an account.
 */
export function createSignIn({
  db,
  redis,
  users,
  otp,
  mailer,
  notifications,
  sessions,
  sessionRepository,
  pepper,
  limits,
}) {
  const windowMs = limits.password_window_minutes * 60_000;
  const failuresKey = (email) => `password:failures:${hmac(pepper, 'subject', email)}`;
  const slotKey = (email) => `password:slot:${hmac(pepper, 'subject', email)}`;
  const answer = { resend_after_seconds: limits.otp_cooldown_seconds, expires_in_seconds: limits.otp_seconds };

  /** Counted before the password is looked at, so that many tries at the same moment are not all "the first". @returns {Promise<number>} */
  async function takeTry(email, ip) {
    const tries = await countScript(redis, [`password:ip:${hmac(pepper, 'ip', ip)}`], [windowMs]);
    if (tries > limits.password_per_ip_window) {
      throw new AppError('RATE_LIMITED', 'Too many tries. Wait a while, or use a code.', {
        retryable: true,
        retryAfter: limits.password_window_minutes * 60,
        details: USE_CODE,
      });
    }
    const failures = await countScript(redis, [failuresKey(email)], [windowMs]);
    if (failures <= limits.password_failures) return failures;
    if (await redis.set(slotKey(email), '1', 'EX', limits.password_slow_seconds, 'NX')) return failures;
    const wait = await redis.ttl(slotKey(email));
    throw new AppError('RATE_LIMITED', 'Too many wrong passwords. Use a code instead, or wait half a minute.', {
      retryable: true,
      retryAfter: Math.max(1, wait),
      details: USE_CODE,
    });
  }

  /** Always answers the same. For an unknown address the code goes nowhere. */
  async function sendCode(purpose, rawEmail, visit) {
    const email = rawEmail.toLowerCase();
    const user = await users.findByEmail(email);
    const { code, expiresAt } = await otp.issue({ purpose, email, ip: visit.ip });
    const data = { purpose, code, minutes: limits.otp_seconds / 60 };
    await mailer.sendCode({ to: email, template: user ? 'code' : 'none', data, expiresAt }, visit.requestId);
    return answer;
  }
  async function useCode(purpose, rawEmail, code) {
    const email = rawEmail.toLowerCase();
    await otp.verify({ purpose, email, code });
    const user = await users.findByEmail(email);
    if (!user) throw new AppError('OTP_INVALID', "That code isn't right. Check the newest email.");
    return user;
  }

  return {
    /** @param {{email: string, password: string}} body @param {import('./sessions.js').Visit} visit */
    async withPassword(body, visit) {
      const email = body.email.toLowerCase();
      const failures = await takeTry(email, visit.ip);
      const user = await users.findForSignIn(email);
      if (!(await checkPassword(user?.password_hash, body.password))) {
        throw wrong(failures >= limits.password_failures ? USE_CODE : []);
      }
      await redis.del(failuresKey(email), slotKey(email));
      delete user.password_hash;
      return sessions.start(user, visit);
    },

    /** @param {string} email @param {import('./sessions.js').Visit} visit */
    sendSignInCode: (email, visit) => sendCode('login', email, visit),
    /** @param {{email: string, code: string}} body @param {import('./sessions.js').Visit} visit */
    withCode: async ({ email, code }, visit) => sessions.start(await useCode('login', email, code), visit),

    /** @param {string} email @param {import('./sessions.js').Visit} visit */
    sendResetCode: (email, visit) => sendCode('reset_password', email, visit),
    /** AUTH-09. @param {{email: string, code: string, password: string}} body @param {import('./sessions.js').Visit} visit */
    async reset({ email, code, password }, visit) {
      // Before the code is used up, so a weak password does not cost a new code.
      assertGoodPassword(password, [email]);
      const user = await useCode('reset_password', email, code);
      const hash = await hashPassword(password);
      await inTransaction(db, async (session) => {
        await users.update(user._id, { password_hash: hash }, session);
        await sessionRepository.endAll(user._id, 'password_changed', { session });
        const data = { at: new Date().toISOString() };
        await mailer.notify({ to: user.email, template: 'password_changed', data }, visit.requestId, session);
        await notifications.security(user, 'password_changed', null, session);
      });
      await redis.del(failuresKey(user.email), slotKey(user.email));
    },
  };
}
