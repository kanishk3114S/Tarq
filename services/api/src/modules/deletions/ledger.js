import { newRequestId } from '../../platform/ids.js';
import { userRef } from '../../platform/user-ref.js';

const ACCOUNTS = 'ledger/accounts/';
const DEBATES = 'ledger/debates/';
/** Backups go after 30 days (PRD 53.3). Older than this, no backup can bring anything back. */
const KEEP_MS = 45 * 24 * 60 * 60 * 1000;

/**
 * What was deleted, written down outside the database, so that a restored backup can have it applied again (PRD 53.5).
 * A backup is older than some deletions, and older than somebody changing their mind about one. Only a reference that
 * nobody can turn back into a person, random ids and times are in it.
 * @param {{storage: any, requests: any, users: any, recordings: any, account: any, refSecret: string, logger: import('pino').Logger, now?: () => number}} dependencies
 */
export function createLedger({ storage, requests, users, recordings, account, refSecret, logger, now = Date.now }) {
  const write = (key, facts) => storage.put(key, Buffer.from(JSON.stringify(facts)), 'application/json');
  const keysOf = async (folder) => {
    const keys = [];
    for await (const { key } of storage.list(folder)) keys.push(key);
    return keys;
  };

  /** The newest word on each account. */
  async function accounts() {
    const newest = new Map();
    for (const key of await keysOf(ACCOUNTS)) {
      const entry = JSON.parse((await storage.get(key)).toString());
      const known = newest.get(entry.user_ref);
      if (!known || known.asked_at < entry.asked_at) newest.set(entry.user_ref, entry);
    }
    return newest;
  }

  /** A wrong or empty bucket looks as if everybody had deleted every recording. */
  async function assertStorage(mayBeEmpty) {
    await storage.ping();
    if (mayBeEmpty) return;
    const isEmpty = async (list) => (await list[Symbol.asyncIterator]().next()).done;
    if ((await isEmpty(storage.list('recordings/'))) && !(await isEmpty(recordings.each())))
      throw new Error(
        'The database knows recordings and this bucket has none. Is OBJECT_STORAGE_BUCKET the right one?',
      );
  }

  return {
    /** Every minute. A row knows whether its present state is written down. */
    async note() {
      for (const row of await requests.unnoted()) {
        const { _id: id, user_ref: ref, status, run_after: due, created_at: at } = row;
        await write(`${ACCOUNTS}${id}`, {
          ...{ id, user_ref: ref, status },
          ...{ run_after: due.toISOString(), asked_at: at.toISOString() },
        });
        await requests.noted(id, status);
      }
    },
    /** Before the debate itself goes. @param {string} id */
    noteDebate: (id) => write(`${DEBATES}${id}`, { at: new Date(now()).toISOString() }),

    /** @returns {Promise<number>} */
    async trim() {
      let count = 0;
      for (const folder of [ACCOUNTS, DEBATES])
        for await (const { key, at } of storage.list(folder)) {
          if (!at || now() - at.getTime() < KEEP_MS) continue;
          await storage.remove(key);
          count += 1;
        }
      return count;
    },

    /**
     * After a restore and before anybody can sign in. It can run twice.
     * @param {(id: string) => Promise<boolean>} removeDebate @param {{storageMayBeEmpty?: boolean}} [options] @returns {Promise<Record<string, number>>}
     */
    async reapply(removeDebate, { storageMayBeEmpty = false } = {}) {
      await assertStorage(storageMayBeEmpty);
      const requestId = newRequestId();
      const done = { accounts_deleted: 0, deletions_scheduled: 0, deletions_cancelled: 0, debates: 0, recordings: 0 };
      const entries = await accounts();
      for await (const user of users.each()) {
        const entry = entries.get(userRef(String(user._id), refSecret));
        if (!entry) continue;
        if (entry.status === 'cancelled') {
          if (await account.undoDeletion(user)) done.deletions_cancelled += 1;
          continue;
        }
        const runAfter = new Date(entry.run_after);
        const isNew = await account.redoDeletion(user, { ...entry, run_after: runAfter });
        if (entry.status === 'completed' || runAfter.getTime() <= now()) {
          await account.runDeletion({ resource_id: entry.id, request_id: requestId });
          done.accounts_deleted += 1;
        } else if (isNew) done.deletions_scheduled += 1;
      }
      for (const key of await keysOf(DEBATES)) if (await removeDebate(key.slice(DEBATES.length))) done.debates += 1;
      // The storage is not part of a backup of the database, so what is missing there was deleted since.
      for await (const row of recordings.each()) {
        if (await storage.head(row.object_key)) continue;
        await recordings.update(row._id, { status: 'deleted', delete_after: null });
        done.recordings += 1;
      }
      logger.info({ event: 'deletions.reapplied', request_id: requestId, ...done });
      return done;
    },
  };
}
