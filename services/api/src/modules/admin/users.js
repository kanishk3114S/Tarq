import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { userRef } from '../../platform/user-ref.js';

const OBJECT_ID = /^[0-9a-f]{24}$/;
const RECENT_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const RUPEE_MICROS = 1_000_000;
const missing = () => new AppError('NOT_FOUND', "We couldn't find that person.");
const refuse = (issue, message) => new AppError('VALIDATION_ERROR', message, { details: [{ field: 'action', issue }] });

/**
 * PRD 26 "Users": enough to help somebody, and nothing they said. This module has no way to a transcript, a report, a
 * topic or a recording, and a test keeps it so.
 * @param {any} dependencies
 */
export function createAdminUsers({
  db,
  users,
  sessionRepository,
  account,
  registration,
  requests,
  debates,
  evaluations,
  usage,
  audit,
  product,
  secret,
  logger,
}) {
  const { inr_per_usd: rate } = product.prices;
  const refOf = (user) => userRef(String(user._id), secret);
  const short = (user) => ({
    id: String(user._id),
    email: user.email,
    username: user.username,
    role: user.role,
    status: user.status,
    created_at: user.created_at.toISOString(),
  });
  async function find(id) {
    const user = OBJECT_ID.test(id) ? await users.find(id) : null;
    if (!user) throw missing();
    return user;
  }
  /** The log keeps a reference that means nothing once the person is gone. */
  const record = (actor, action, user, change, requestId, session) =>
    audit.add(
      {
        actor_id: actor._id,
        action: `user.${action}`,
        target_type: 'user',
        target_id: refOf(user),
        before: { status: user.status },
        after: change,
        request_id: requestId,
      },
      session,
    );

  async function detail(id) {
    const user = await find(id);
    const since = new Date(Date.now() - RECENT_DAYS * DAY_MS);
    const [spent, modes, failedReports, sessions, work] = await Promise.all([
      usage.ofPerson(refOf(user), since),
      debates.countByMode(user._id, since),
      evaluations.failedOf(user._id, since),
      sessionRepository.listLive(user._id),
      requests.newestOf(user._id),
    ]);
    return {
      ...short(user),
      email_verified: Boolean(user.email_verified_at),
      last_active_at: sessions[0]?.last_used_at.toISOString() ?? null,
      sessions: sessions.length,
      recent_days: RECENT_DAYS,
      debates: Object.fromEntries(
        ['solo', 'duo', 'group'].map((mode) => [mode, modes.find(({ _id: name }) => name === mode)?.count ?? 0]),
      ),
      usage: spent.map(({ _id: purpose, micros, calls, unpriced }) => ({
        purpose,
        calls,
        unpriced,
        cost_inr: Math.round((micros / RUPEE_MICROS) * rate * 100) / 100,
      })),
      health: {
        failed_reports: failedReports,
        requests: work.map(({ type, status, created_at: at, run_after: due }) => ({
          type,
          status,
          requested_at: at.toISOString(),
          run_after: due?.toISOString() ?? null,
        })),
      },
    };
  }

  const ACTIONS = {
    async suspend(actor, user, reason, visit) {
      await inTransaction(db, async (session) => {
        if (!(await users.setStatus(user._id, 'active', 'suspended', session)))
          throw refuse('wrong_status', 'Only an active account can be suspended.');
        await sessionRepository.endAll(user._id, 'suspended', { session });
        await record(actor, 'suspend', user, { status: 'suspended', reason }, visit.requestId, session);
      });
    },
    async unsuspend(actor, user, reason, visit) {
      await inTransaction(db, async (session) => {
        if (!(await users.setStatus(user._id, 'suspended', 'active', session)))
          throw refuse('wrong_status', 'This account is not suspended.');
        await record(actor, 'unsuspend', user, { status: 'active', reason }, visit.requestId, session);
      });
    },
    /** The same seven days and the same emails as when the person asks. Signing in stops it. */
    async delete(actor, user, reason, visit) {
      if (user.status !== 'active') throw refuse('wrong_status', 'Only an active account can be deleted here.');
      await account.startDeletion(user, visit, (session) =>
        record(actor, 'delete', user, { status: 'deleting', reason }, visit.requestId, session),
      );
    },
  };

  return {
    detail,
    /** Only the whole address, id or username, so nobody can leaf through people. @param {string} raw */
    async search(raw) {
      const query = raw.trim().toLowerCase();
      const byEmail = query.includes('@');
      const user = OBJECT_ID.test(query)
        ? await users.find(query)
        : await (byEmail ? users.findByEmail(query) : users.findByUsername(query));
      return {
        users: user ? [short(user)] : [],
        waiting_for_code: byEmail && !user && (await registration.isWaiting(query)),
      };
    },
    /** @param {any} actor @param {string} id @param {{action: string, reason: string}} body @param {any} visit */
    async act(actor, id, { action, reason }, visit) {
      const user = await find(id);
      if (String(user._id) === String(actor._id)) throw refuse('yourself', 'You cannot do this to your own account.');
      if (user.role === 'admin') throw refuse('admin', 'Take the admin role away first, with the command.');
      await ACTIONS[action](actor, user, reason, visit);
      logger.info({ event: 'admin.user_changed', action, request_id: visit.requestId });
      return detail(id);
    },
    /** Nobody is a user before the code was right (D-10), so this is for a sign-up that is still open. */
    async resend(actor, rawEmail, visit) {
      const email = rawEmail.trim().toLowerCase();
      if (!(await registration.isWaiting(email)))
        throw new AppError('NOT_FOUND', 'No sign-up is waiting for a code at this address.');
      const sent = await registration.resendTo(email, visit);
      await inTransaction(db, (session) =>
        audit.add(
          {
            actor_id: actor._id,
            action: 'registration.resend',
            target_type: 'registration',
            target_id: userRef(email, secret),
            request_id: visit.requestId,
          },
          session,
        ),
      );
      return { resend_after_seconds: sent.resend_after_seconds };
    },
  };
}
