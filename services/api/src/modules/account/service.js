import { inTransaction, isDuplicate } from '../../platform/db.js';
import { open, seal } from '../../platform/crypto.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { userRef } from '../../platform/user-ref.js';
import { assertGoodPassword, hashPassword } from '../auth/passwords.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DUE_BATCH = 100;

/**
 * Changes to how somebody signs in, and deletion of everything (PRD 18.3, 53.5).
 * @param {any} dependencies `erasers` delete one module's data each and may be run again after a crash.
 */
export function createAccount({
  db,
  users,
  sessionRepository,
  requests,
  otp,
  mailer,
  notifications,
  outbox,
  queues,
  erasers,
  secret,
  refSecret,
  auth,
  limits,
  logger,
}) {
  const sent = { resend_after_seconds: auth.otp_cooldown_seconds, expires_in_seconds: auth.otp_seconds };

  async function sendCode({ purpose, email, visit, deliver = true }) {
    const { code, expiresAt } = await otp.issue({ purpose, email, ip: visit.ip });
    const data = { purpose, code, minutes: auth.otp_seconds / 60 };
    await mailer.sendCode({ to: email, template: deliver ? 'code' : 'none', data, expiresAt }, visit.requestId);
    return sent;
  }

  /** Null when the key was changed since: a missing last email must never stop a deletion. */
  function addressOf(request) {
    if (!request.sealed_address) return null;
    try {
      return open(request.sealed_address, secret).email;
    } catch (error) {
      logger.warn({ event: 'account.address_unreadable', resource_id: request._id, err: error });
      return null;
    }
  }

  return {
    /** @param {{user: any, session: any}} current @param {string} password @param {import('../auth/sessions.js').Visit} visit */
    async changePassword({ user, session }, password, visit) {
      assertGoodPassword(password, [user.email, user.name]);
      const hash = await hashPassword(password);
      await inTransaction(db, async (transaction) => {
        await users.update(user._id, { password_hash: hash }, transaction);
        await sessionRepository.endAll(user._id, 'password_changed', { except: session._id, session: transaction });
        const data = { at: new Date().toISOString() };
        await mailer.notify({ to: user.email, template: 'password_changed', data }, visit.requestId, transaction);
        await notifications.security(user, 'password_changed', null, transaction);
      });
    },

    /** The code goes to the new address. One that is already in use gets the same answer and no code. */
    async sendEmailCode(rawEmail, visit) {
      const email = rawEmail.toLowerCase();
      return sendCode({ purpose: 'change_email', email, visit, deliver: !(await users.findByEmail(email)) });
    },
    /** @param {{user: any, session: any}} current @param {{email: string, code: string}} body @param {import('../auth/sessions.js').Visit} visit */
    async changeEmail({ user, session }, { email: rawEmail, code }, visit) {
      const email = rawEmail.toLowerCase();
      await otp.verify({ purpose: 'change_email', email, code });
      try {
        return await inTransaction(db, async (transaction) => {
          const saved = await users.update(user._id, { email, email_verified_at: new Date() }, transaction);
          await sessionRepository.endAll(user._id, 'signed_out_everywhere', {
            except: session._id,
            session: transaction,
          });
          const data = { at: new Date().toISOString() };
          await mailer.notify({ to: user.email, template: 'email_changed', data }, visit.requestId, transaction);
          await notifications.security(user, 'email_changed', null, transaction);
          return saved;
        });
      } catch (error) {
        if (isDuplicate(error, 'email'))
          throw new AppError('OTP_INVALID', "That code isn't right. Check the newest email.");
        throw error;
      }
    },

    /** PRD 26: the admin area asks for a code every few hours. @param {any} user @param {import('../auth/sessions.js').Visit} visit */
    sendStepUpCode: (user, visit) => sendCode({ purpose: 'admin_step_up', email: user.email, visit }),
    /** @param {{user: any, session: any}} current @param {string} code */
    async stepUp({ user, session }, code) {
      await otp.verify({ purpose: 'admin_step_up', email: user.email, code });
      const opened = await sessionRepository.stepUp(session._id);
      if (!opened) throw new AppError('SESSION_EXPIRED', 'Sign in again to go on.');
      logger.info({ event: 'admin.stepped_up', user_id: String(user._id), session_id: String(session._id) });
      return opened;
    },

    /** @param {any} user @param {import('../auth/sessions.js').Visit} visit */
    sendDeletionCode: (user, visit) => sendCode({ purpose: 'delete_account', email: user.email, visit }),
    /** Ends every session now and deletes after the waiting time, unless the person signs in again. */
    async scheduleDeletion(user, code, visit) {
      await otp.verify({ purpose: 'delete_account', email: user.email, code });
      return this.startDeletion(user, visit);
    },
    /** @param {any} user @param {import('../auth/sessions.js').Visit} visit @param {(session: import('mongoose').ClientSession) => Promise<any>} [also] In the same transaction. */
    async startDeletion(user, visit, also) {
      const runAfter = new Date(Date.now() + limits.deletion_grace_days * DAY_MS);
      await inTransaction(db, async (session) => {
        if (!(await users.setStatus(user._id, 'active', 'deleting', session))) {
          throw new AppError('SESSION_EXPIRED', 'Sign in again to go on.');
        }
        const request = {
          _id: newResourceId('del'),
          user_id: user._id,
          user_ref: userRef(String(user._id), refSecret),
          type: 'deletion',
          run_after: runAfter,
          sealed_address: seal({ email: user.email }, secret),
        };
        await requests.create(request, session);
        await sessionRepository.endAll(user._id, 'deleting', { session });
        const data = { at: runAfter.toISOString() };
        await mailer.notify({ to: user.email, template: 'deletion_scheduled', data }, visit.requestId, session);
        await also?.(session);
      });
      logger.info({ event: 'account.deletion_scheduled', user_id: String(user._id) });
      return { status: 'scheduled', scheduled_for: runAfter.toISOString() };
    },

    /** For a restored backup: the deletion that it has forgotten. @param {any} user @param {{id: string, status: string, run_after: Date}} entry @returns {Promise<boolean>} False when the backup knew it. */
    async redoDeletion(user, { id, status, run_after: runAfter }) {
      return inTransaction(db, async (session) => {
        await sessionRepository.endAll(user._id, 'deleting', { session });
        await users.setStatus(user._id, 'active', 'deleting', session);
        if (await requests.findOpen(user._id)) return false;
        const request = {
          ...{ _id: id, user_id: user._id, user_ref: userRef(String(user._id), refSecret) },
          ...{ type: 'deletion', run_after: runAfter },
          // Whoever was told that everything is gone is not told twice.
          sealed_address: status === 'completed' ? null : seal({ email: user.email }, secret),
        };
        await requests.create(request, session);
        return true;
      });
    },
    /** For a restored backup: this person had changed their mind. @param {any} user @returns {Promise<boolean>} */
    async undoDeletion(user) {
      return inTransaction(db, async (session) => {
        if (!(await requests.cancel(user._id, session))) return false;
        await users.setStatus(user._id, 'deleting', 'active', session);
        return true;
      });
    },

    /** Queue every deletion whose waiting time is over. Asking twice is harmless: the job id is the request. */
    async queueDueDeletions(requestId) {
      for (const { _id: id } of await requests.findDue(new Date(), DUE_BATCH)) {
        const jobId = `account.${id}`;
        const old = await queues.account.getJob(jobId);
        // A job that gave up would block its own id for 14 days, and a deletion may never be forgotten.
        if (old && (await old.isFailed())) await old.remove();
        await queues.account.add('delete', { request_id: requestId, resource_id: id }, { jobId });
      }
    },

    /** Delete everything about one person. Every step can run twice, so a crash resumes here (PRD 53.5). */
    async runDeletion({ resource_id: id, request_id: requestId }) {
      const request = await requests.start(id, new Date());
      if (!request) return;
      for (const { name, erase } of erasers) {
        await erase(request.user_id);
        logger.info({ event: 'account.erased', request_id: requestId, resource_id: id, part: name });
      }
      await inTransaction(db, async (session) => {
        const { modifiedCount } = await requests.complete(id, session);
        if (!modifiedCount) return;
        const email = addressOf(request);
        if (email) await mailer.notify({ to: email, template: 'deletion_done' }, requestId, session);
      });
      await outbox.relay();
      logger.info({ event: 'account.deleted', request_id: requestId, resource_id: id });
    },
  };
}
