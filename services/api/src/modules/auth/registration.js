import { inTransaction, isDuplicate } from '../../platform/db.js';
import { open, seal, sha256 } from '../../platform/crypto.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { randomUsername } from '../users/usernames.js';
import { assertGoodPassword, hashPassword } from './passwords.js';

const USERNAME_TRIES = 5;
const keyFor = (id) => `registration:${id}`;
const waitingKey = (email) => `registration-of:${sha256(email)}`;
const gone = () => new AppError('OTP_EXPIRED', 'That code has run out. Ask for a new one.');

/** Falls back to UTC, because a wrong clock setting must not stop anybody from signing up. */
export const safeTimezone = (value) => {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
};

/**
 * PRD 18.1. Nobody becomes a user before the code is right (D-10). An address that already has an account goes down
 * the same path with a code that is never sent, so answers, limits and timing are the same for both.
 */
export function createRegistration({
  db,
  redis,
  users,
  consents,
  otp,
  mailer,
  sessions,
  switches,
  secret,
  config,
  limits,
  webOrigin,
}) {
  const seconds = limits.registration_minutes * 60;

  async function sendCode(id, pending, visit) {
    const { email } = pending;
    const { code, expiresAt } = await otp.issue({ purpose: 'register', email, ip: visit.ip });
    const message = pending.taken
      ? { to: email, template: 'already_registered', data: { signInUrl: `${webOrigin}/login` } }
      : {
          to: email,
          template: 'code',
          data: { purpose: 'register', code, minutes: limits.otp_seconds / 60 },
          expiresAt,
        };
    await mailer.sendCode(message, visit.requestId);
  }
  const answer = (id) => ({
    registration_id: id,
    resend_after_seconds: limits.otp_cooldown_seconds,
    expires_in_seconds: limits.otp_seconds,
  });
  async function read(id) {
    const sealed = await redis.get(keyFor(id));
    return sealed ? open(sealed, secret) : null;
  }

  async function createUser(pending, tries = USERNAME_TRIES) {
    const now = new Date();
    try {
      return await inTransaction(db, async (session) => {
        const user = await users.create(
          {
            email: pending.email,
            password_hash: pending.password_hash,
            email_verified_at: now,
            adult_confirmed_at: new Date(pending.confirmed_at),
            name: pending.name,
            display_name: pending.name.split(/\s+/)[0],
            username: randomUsername(),
            timezone: pending.timezone,
          },
          session,
        );
        const accepted = { user_id: user._id, granted: true, source: 'registration' };
        await consents.add(
          [
            { ...accepted, purpose: 'terms', document_version: pending.terms_version },
            { ...accepted, purpose: 'privacy', document_version: pending.privacy_version },
          ],
          session,
        );
        return user;
      });
    } catch (error) {
      if (isDuplicate(error, 'username') && tries > 1) return createUser(pending, tries - 1);
      // Somebody finished the same registration in another tab a moment ago.
      if (isDuplicate(error, 'email')) throw gone();
      throw error;
    }
  }

  return {
    /** @param {any} body @param {import('./sessions.js').Visit} visit */
    async register(body, visit) {
      await switches.fresh();
      switches.assertOn('registrations', 'New accounts are closed for a while. Existing ones work as always.');
      const email = body.email.toLowerCase();
      const stale = ['terms_version', 'privacy_version'].filter((field) => body[field] !== config[field]);
      if (stale.length) {
        throw new AppError('VALIDATION_ERROR', 'The terms have changed. Reload the page and read them again.', {
          details: stale.map((field) => ({ field, issue: 'outdated' })),
        });
      }
      assertGoodPassword(body.password, [email, body.name]);
      const [hash, existing] = await Promise.all([hashPassword(body.password), users.findByEmail(email)]);
      const pending = {
        email,
        taken: Boolean(existing),
        name: body.name,
        password_hash: hash,
        confirmed_at: new Date().toISOString(),
        terms_version: body.terms_version,
        privacy_version: body.privacy_version,
        timezone: safeTimezone(body.timezone),
      };
      const id = newResourceId('reg');
      await redis.set(keyFor(id), seal(pending, secret), 'EX', seconds);
      if (!existing) await redis.set(waitingKey(email), id, 'EX', seconds);
      try {
        await sendCode(id, pending, visit);
      } catch (error) {
        // Sending the form twice is fine: the code from a moment ago still works for this one.
        if (error.code !== 'OTP_COOLDOWN' || !(await otp.isWaiting('register', email))) throw error;
        return { ...answer(id), resend_after_seconds: error.retryAfter };
      }
      return answer(id);
    },

    /** @param {string} id @param {import('./sessions.js').Visit} visit */
    async resend(id, visit) {
      const pending = await read(id);
      if (!pending) throw new AppError('OTP_EXPIRED', 'This sign-up has run out. Start again.');
      await sendCode(id, pending, visit);
      return answer(id);
    },

    /** For the team (PRD 26): is a sign-up with this address waiting for its code? @param {string} email */
    isWaiting: async (email) => Boolean(await redis.get(waitingKey(email))),
    /** @param {string} email @param {import('./sessions.js').Visit} visit */
    async resendTo(email, visit) {
      return this.resend(String(await redis.get(waitingKey(email))), visit);
    },

    /** @param {{registration_id: string, code: string}} body @param {import('./sessions.js').Visit} visit */
    async verify({ registration_id: id, code }, visit) {
      const pending = await read(id);
      if (!pending) throw gone();
      await otp.verify({ purpose: 'register', email: pending.email, code });
      await redis.del(keyFor(id), waitingKey(pending.email));
      if (pending.taken) throw gone();
      return sessions.start(await createUser(pending), visit, { isNew: true });
    },
  };
}
