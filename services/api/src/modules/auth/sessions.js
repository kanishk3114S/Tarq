import { SIGNALS } from '../alerts/signals.js';
import mongoose from 'mongoose';
import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { deviceName, ipPrefix } from './device.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const expired = () => new AppError('SESSION_EXPIRED', 'Sign in again to go on.');
const missing = () => new AppError('NOT_FOUND', "We couldn't find that.");

/**
 * @typedef {{ip: string, userAgent: string | undefined, requestId: string, refreshToken?: string, country?: string | null}} Visit
 * What a request says about where it came from.
 */

/** Sign-ins: start, refresh, list and end (PRD 18.4). */
export function createSessions({
  db,
  sessions,
  users,
  requests,
  tokens,
  mailer,
  notifications,
  signals,
  limits,
  logger,
}) {
  const lifetime = (now, endsAt) => new Date(Math.min(now.getTime() + limits.refresh_days * DAY_MS, endsAt.getTime()));
  const access = (user, session) =>
    tokens.signAccess({ userId: String(user._id), sessionId: String(session._id), role: user.role });
  const maxAge = (session) => session.expires_at.getTime() - Date.now();

  /** Signing in is how somebody changes their mind about a deletion (PRD 53.5). */
  async function welcomeBack(user, requestId) {
    const back = await inTransaction(db, async (session) => {
      if (!(await requests.cancel(user._id, session))) return null;
      const active = await users.setStatus(user._id, 'deleting', 'active', session);
      if (!active) return null;
      const data = { at: new Date().toISOString() };
      await mailer.notify({ to: user.email, template: 'deletion_cancelled', data }, requestId, session);
      await notifications.security(active, 'deletion_cancelled', null, session);
      return active;
    });
    if (!back) throw new AppError('INVALID_CREDENTIALS', 'Email or password is incorrect.');
    logger.info({ event: 'account.deletion_cancelled', user_id: String(user._id) });
    return back;
  }

  /** End what a refresh token belongs to, when this browser signs in again or signs out. */
  async function endByToken(token, reason) {
    const known = tokens.readRefresh(token);
    if (known) await sessions.end({ family_id: known.family }, reason);
  }

  return {
    /** Start a session after a password or code was right. @param {any} user @param {Visit} visit @param {{isNew?: boolean}} [options] */
    async start(user, visit, { isNew = false } = {}) {
      if (user.status === 'suspended') {
        throw new AppError('ACCOUNT_SUSPENDED', 'This account is suspended.');
      }
      const person = user.status === 'deleting' ? await welcomeBack(user, visit.requestId) : user;
      await endByToken(visit.refreshToken, 'replaced');
      const now = new Date();
      const device = deviceName(visit.userAgent);
      const isStrange = !isNew && (await sessions.hasAny(person._id)) && !(await sessions.knows(person._id, device));
      const { family, token } = tokens.newRefresh();
      const endsAt = new Date(now.getTime() + limits.refresh_max_days * DAY_MS);
      const session = await inTransaction(db, async (transaction) => {
        if (isStrange) {
          const notice = { to: person.email, template: 'new_sign_in', data: { device, at: now.toISOString() } };
          await mailer.notify(notice, visit.requestId, transaction);
          await notifications.security(person, 'new_sign_in', device, transaction);
        }
        return sessions.create(
          {
            user_id: person._id,
            family_id: family,
            token_hash: tokens.hash(token),
            authenticated_at: now,
            device,
            ip_prefix: ipPrefix(visit.ip),
            country: visit.country ?? null,
            last_used_at: now,
            expires_at: lifetime(now, endsAt),
            ends_at: endsAt,
          },
          transaction,
        );
      });
      logger.info({ event: 'auth.signed_in', user_id: String(person._id), session_id: String(session._id) });
      return { user: person, accessToken: await access(person, session), refresh: { token, maxAge: maxAge(session) } };
    },

    /**
     * AUTH-11 and AUTH-12. Every use makes a new token. The one before it works for a few seconds more, because two
     * tabs may ask together, but only gets an access token. Anything older ends the whole sign-in.
     * @param {Visit} visit
     */
    async refresh({ refreshToken, requestId }) {
      const known = tokens.readRefresh(refreshToken);
      if (!known) throw expired();
      const next = tokens.newRefresh(known.family);
      const now = new Date();
      let session = await sessions.rotate(known.hash, (current) => ({
        token_hash: tokens.hash(next.token),
        previous_token_hash: known.hash,
        rotated_at: now,
        last_used_at: now,
        expires_at: lifetime(now, current.ends_at),
      }));
      const rotated = Boolean(session);
      session ??= await sessions.findFamily(known.family);
      if (!session || session.revoked_at || session.expires_at <= now) throw expired();
      const user = await users.find(session.user_id);
      if (user?.status !== 'active') throw expired();
      if (!rotated) {
        const inGrace =
          session.previous_token_hash === known.hash &&
          now.getTime() - session.rotated_at.getTime() <= limits.refresh_grace_seconds * 1000;
        if (!inGrace) {
          await inTransaction(db, async (transaction) => {
            if (!(await sessions.end({ _id: session._id }, 'reused', transaction))) return;
            const data = { device: session.device, at: now.toISOString() };
            await mailer.notify({ to: user.email, template: 'token_reuse', data }, requestId, transaction);
            await notifications.security(user, 'token_reuse', session.device, transaction);
          });
          signals.note(SIGNALS.tokenReuse);
          logger.warn({ event: 'auth.refresh_reused', user_id: String(user._id), session_id: String(session._id) });
          throw expired();
        }
      }
      return {
        user,
        accessToken: await access(user, session),
        refresh: rotated ? { token: next.token, maxAge: maxAge(session) } : null,
      };
    },

    /** Who is asking? Read from the database each time, so ending a session works at once. @param {string} accessToken */
    async authenticate(accessToken) {
      const { userId, sessionId } = await tokens.readAccess(accessToken);
      const [session, user] = await Promise.all([sessions.findLive(sessionId, userId), users.find(userId)]);
      if (user?.status === 'suspended') throw new AppError('ACCOUNT_SUSPENDED', 'This account is suspended.');
      if (!session || user?.status !== 'active') throw expired();
      return { user, session };
    },

    /** Is this sign-in still good? For what stays open longer than one request. @param {any} session */
    async isLive(session) {
      const [live, user] = await Promise.all([
        sessions.findLive(session._id, session.user_id),
        users.find(session.user_id),
      ]);
      return Boolean(live) && user?.status === 'active';
    },

    /** Whose token this is, or null. Only reads it, so it says nothing about what they may do. @param {string} accessToken */
    identify: async (accessToken) => {
      try {
        return (await tokens.readAccess(accessToken)).userId;
      } catch {
        return null;
      }
    },

    /** AUTH-15. @param {any} session */
    assertRecent(session) {
      if (Date.now() - session.authenticated_at.getTime() > limits.recent_auth_minutes * 60_000) {
        throw new AppError('RECENT_AUTH_REQUIRED', 'Confirm that it is you: sign in once more.');
      }
    },

    /** @param {string | undefined} token */
    signOut: (token) => endByToken(token, 'signed_out'),
    /** @param {any} userId */
    signOutEverywhere: (userId) => sessions.endAll(userId, 'signed_out_everywhere'),

    /** @param {any} userId @param {any} currentId */
    list: async (userId, currentId) =>
      (await sessions.listLive(userId)).map((session) => ({
        id: String(session._id),
        device: session.device,
        country: session.country ?? null,
        current: String(session._id) === String(currentId),
        created_at: session.created_at.toISOString(),
        last_used_at: session.last_used_at.toISOString(),
      })),
    /** Somebody else's session answers like one that does not exist. @param {any} userId @param {string} id */
    async endOne(userId, id) {
      if (!mongoose.isObjectIdOrHexString(id)) throw missing();
      if (!(await sessions.end({ _id: id, user_id: userId }, 'signed_out'))) throw missing();
    },
  };
}
