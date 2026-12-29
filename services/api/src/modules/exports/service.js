import { inTransaction, isDuplicate } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { userRef } from '../../platform/user-ref.js';
import { withArchive } from './archive.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BATCH = 100;
const MB = 1024 * 1024;
const ID = /^exp_[0-9a-f]{32}$/;
const STATUS = { scheduled: 'preparing', running: 'preparing', ready: 'ready', failed: 'failed', expired: 'expired' };
const folderOf = (id) => `exports/${id}/`;
const iso = (date) => date?.toISOString() ?? null;
const missing = () => new AppError('NOT_FOUND', "We couldn't find that copy. Ask for a new one.");

const present = (row) => ({
  id: row._id,
  status: STATUS[row.status],
  created_at: iso(row.created_at),
  expires_at: iso(row.expires_at),
  size_bytes: row.size_bytes,
  recordings: row.recordings,
  recordings_left_out: row.recordings_left_out,
});

/**
 * A copy of everything about one person (PRD 53.4). It waits in private storage for three days, and only a recent
 * sign-in opens it: the email holds no link to the file itself.
 * @param {any} dependencies
 */
export function createExports({
  db,
  requests,
  idempotency,
  outbox,
  storage,
  mailer,
  notifications,
  users,
  limits,
  refSecret,
  webOrigin,
  logger,
}) {
  const nextAt = (row) => {
    const at = row && row.status !== 'failed' ? new Date(row.created_at.getTime() + DAY_MS) : null;
    return at && at > new Date() ? at : null;
  };
  /** Tells about it only if nobody deleted the account while it was made. */
  const save = (row, facts, requestId) =>
    inTransaction(db, async (session) => {
      const user = await users.find(row.user_id);
      const saved = user?.status === 'active' && (await requests.exportReady(row._id, facts, session));
      if (!saved) return false;
      const data = { url: `${webOrigin}/app/settings/privacy`, hours: limits.export_hours };
      await mailer.notify({ to: user.email, template: 'export_ready', data }, requestId, session);
      await notifications.add(user, { type: 'export_ready', entity_id: row._id }, session);
      return true;
    });

  return {
    /** The newest one, and when another may be asked for. @param {any} userId */
    async latest(userId) {
      const row = await requests.newestExport(userId);
      return { latest: row ? present(row) : null, next_at: iso(nextAt(row)) };
    },
    /** @param {any} userId @param {string} id */
    async get(userId, id) {
      const row = ID.test(id) ? await requests.findExport(userId, id) : null;
      if (!row) throw missing();
      return present(row);
    },

    /** Once a day. @param {any} user @param {unknown} key @param {string} requestId */
    async create(user, key, requestId) {
      const id = newResourceId('exp');
      const wait = (at) =>
        new AppError('QUOTA_EXCEEDED', 'You can ask for a copy once a day.', {
          ...(at && { details: [{ field: 'export', issue: `next_at:${at.toISOString()}` }] }),
        });
      let resourceId;
      try {
        ({ resourceId } = await idempotency.once({
          scope: `${user._id}:export`,
          key,
          body: {},
          resourceId: id,
          create: async (session) => {
            const next = nextAt(await requests.newestExport(user._id));
            if (next) throw wait(next);
            await requests.create(
              {
                _id: id,
                user_id: user._id,
                user_ref: userRef(String(user._id), refSecret),
                type: 'export',
                run_after: new Date(),
              },
              session,
            );
            const payload = { request_id: requestId, resource_id: id };
            await outbox.add({ queue: 'account', name: 'export', job_id: `account.${id}`, payload }, session);
          },
        }));
      } catch (error) {
        // Two requests at the same moment: the index let one of them through.
        if (isDuplicate(error, 'one_open')) throw wait(null);
        throw error;
      }
      logger.info({ event: 'export.requested', user_id: String(user._id), resource_id: resourceId });
      return this.get(user._id, resourceId);
    },

    /** A link for five minutes. @param {any} userId @param {string} id */
    async download(userId, id) {
      const row = ID.test(id) ? await requests.findExport(userId, id) : null;
      if (row?.status !== 'ready' || row.expires_at <= new Date()) throw missing();
      const seconds = Math.min(300, Math.ceil((row.expires_at.getTime() - Date.now()) / 1000));
      logger.info({ event: 'export.opened', user_id: String(userId), resource_id: id });
      return {
        url: await storage.downloadUrl(`${folderOf(id)}tarq-data.zip`, { seconds, filename: 'tarq-data.zip' }),
        expires_at: new Date(Date.now() + seconds * 1000).toISOString(),
      };
    },

    /** One job. Doing it twice writes the same file twice. @param {{resource_id: string, request_id: string}} payload @param {AbortSignal} signal */
    async run({ resource_id: id, request_id: requestId }, signal) {
      const row = await requests.startExport(id);
      if (!row) return;
      const options = { db, storage, userId: row.user_id, maxAudioBytes: limits.export_audio_mb * MB, signal };
      const saved = await withArchive(options, async ({ path, size, recordings, leftOut }) => {
        await storage.putFile(`${folderOf(id)}tarq-data.zip`, path, { size, contentType: 'application/zip', signal });
        const facts = {
          size_bytes: size,
          recordings,
          recordings_left_out: leftOut,
          expires_at: new Date(Date.now() + limits.export_hours * HOUR_MS),
        };
        return save(row, facts, requestId);
      });
      if (saved) await outbox.relay();
      else {
        await requests.failExport(id);
        await storage.removeFolder(folderOf(id));
      }
      logger.info({ event: saved ? 'export.ready' : 'export.dropped', resource_id: id, request_id: requestId });
    },
    /** No attempts are left. The person may ask again at once. @param {string} id */
    async fail(id) {
      await requests.failExport(id);
      await storage.removeFolder(folderOf(id));
      logger.error({ event: 'export.failed', resource_id: id });
    },

    /** Three days are over, or a whole day passed and nothing came. */
    async sweep() {
      for (const { _id: id } of await requests.exportsStuck(new Date(Date.now() - DAY_MS), BATCH)) await this.fail(id);
      for (const { _id: id } of await requests.exportsOver(new Date(), BATCH)) {
        await storage.removeFolder(folderOf(id));
        await requests.expireExport(id);
        logger.info({ event: 'export.expired', resource_id: id });
      }
    },
    /** @param {any} userId */
    async erase(userId) {
      for (const id of await requests.exportIds(userId)) await storage.removeFolder(folderOf(id));
    },
  };
}
