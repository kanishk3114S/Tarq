import { open, seal } from '../../platform/crypto.js';
import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { afterQuietHours } from '../../platform/local-time.js';
import { EMAIL_SWITCHES, RULES, channelsOf } from './rules.js';

const BATCH = 100;
/** Two heartbeats of a live line and some room, so a slow one does not count as gone. */
const PRESENT_SECONDS = 40;
const presentKey = (userId, debateId) => `present:${userId}:${debateId}`;

const present = (row) => ({
  id: row._id,
  type: row.type,
  debate_id: row.debate_id ?? null,
  title: row.title ?? null,
  count: row.count ?? null,
  read: row.read_at !== null,
  created_at: row.created_at.toISOString(),
});

/**
 * What happened while somebody was away, in the app and by email if they want it (PRD 25).
 * @param {{db: any, redis: any, notifications: any, users: any, mailer: any, secret: string, origins: {api: string, web: string}, quiet: {from: number, until: number}, logger: import('pino').Logger}} dependencies
 */
export function createNotifications({ db, redis, notifications, users, mailer, secret, origins, quiet, logger }) {
  const linksFor = (user, name) => {
    const token = seal({ user: String(user._id), stop: name }, secret);
    // The page reads it from behind the hash, which no server and no log ever sees. A mail program has no such place.
    return {
      page: `${origins.web}/unsubscribe#${token}`,
      oneClick: `${origins.api}/api/v1/notifications/unsubscribe?token=${encodeURIComponent(token)}`,
    };
  };

  async function sendEmail(row, now, requestId) {
    const user = await users.find(row.user_id);
    const { email: wanted } = user ? channelsOf(user, row.type) : { email: false };
    // Asked again: the switch, the clock and the account may have changed since it was written down.
    const allowed = wanted && user.status === 'active' && row.read_at === null;
    const at = allowed ? afterQuietHours(now, user.timezone, quiet) : now;
    const later = at > now ? at : null;
    await inTransaction(db, async (session) => {
      if (!(await notifications.takeEmail(row._id, later, session)) || later || !allowed) return;
      const links = linksFor(user, RULES[row.type].email);
      const data = { url: `${origins.web}/app`, debate_id: row.debate_id ?? null, count: row.count, stop: links.page };
      const message = { to: user.email, template: row.type, data, unsubscribe: links.oneClick };
      await mailer.notify(message, requestId, session);
    });
  }

  return {
    /**
     * NOTIF-03: once per person, kind and thing.
     * @param {any} user @param {{type: string, entity_id: string, debate_id?: string, title?: string, count?: number}} row
     * @param {import('mongoose').ClientSession} [session] @returns {Promise<boolean>} False when nobody wants it, or it was told before.
     */
    async add(user, row, session) {
      const { app, email } = channelsOf(user, row.type);
      if (!app && !email) return false;
      const now = new Date();
      const emailAt = email ? afterQuietHours(now, user.timezone, quiet) : null;
      return notifications.add({ ...row, user_id: user._id, in_app: app, email_at: emailAt }, session);
    },
    /** Each of these is a thing of its own, so none is held back as a repeat. @param {any} user @param {string} type @param {string | null} device @param {import('mongoose').ClientSession} session */
    security(user, type, device, session) {
      return this.add(user, { type, entity_id: newResourceId('sec'), title: device }, session);
    },
    /** @param {any} userId */
    async list(userId) {
      const [rows, unread] = await Promise.all([notifications.newest(userId), notifications.unread(userId)]);
      return { unread, notifications: rows.map(present) };
    },
    /** @param {any} userId @param {{ids?: string[], all?: true}} body */
    async read(userId, { ids, all }) {
      await notifications.read(userId, all ? null : ids);
      return this.list(userId);
    },
    settle: notifications.settle,
    erase: notifications.erase,

    /** Somebody is on the page where the report appears, so nobody has to tell them. @param {any} userId @param {string} debateId */
    here: (userId, debateId) => redis.set(presentKey(userId, debateId), '1', 'EX', PRESENT_SECONDS),
    /** @param {any} userId @param {string} debateId */
    gone: (userId, debateId) => redis.del(presentKey(userId, debateId)),
    /** @param {any} userId @param {string} debateId */
    isHere: async (userId, debateId) => (await redis.exists(presentKey(userId, debateId))) === 1,

    /** NOTIF-01. Works without signing in, because the token says who and what. @param {unknown} token */
    async unsubscribe(token) {
      let found;
      try {
        found = open(String(token ?? ''), secret);
      } catch {
        found = null;
      }
      if (!found || !EMAIL_SWITCHES.includes(found.stop)) {
        throw new AppError('BAD_REQUEST', 'This link does not work. Change your emails in Settings.');
      }
      // Somebody who deleted their account gets the same answer: there are no emails any more.
      await users.updateSettings(found.user, { notifications: { [found.stop]: false } });
      return { stopped: found.stop };
    },

    /** Emails that may leave now. One that fails does not hold up the others. @param {string} requestId */
    async sweepEmails(requestId) {
      const now = new Date();
      for (const row of await notifications.emailsDue(now, BATCH)) {
        try {
          await sendEmail(row, now, requestId);
        } catch (error) {
          logger.error({ event: 'notification.email_failed', request_id: requestId, resource_id: row._id, err: error });
        }
      }
    },
  };
}
