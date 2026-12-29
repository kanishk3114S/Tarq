/**
 * Recordings that are not safe on the server yet, on this device only (VOICE-03, SOLO-04). Every second of sound is
 * written down as it comes in, so a crash, a reload or a lost connection loses nothing. Nothing stays longer than a day.
 */
const NAME = 'tarq-audio';
const VERSION = 1;
export const KEPT_MS = 24 * 60 * 60 * 1000;

/**
 * A take is one go at speaking. It has several parts when it was paused, because each part is a file of its own.
 * @typedef {{id: string, owner: string, debate_id: string, number: number, types: string[], elapsed_ms: number,
 *   finished: boolean, turn_id: string | null, created_at: number}} Take
 */

const asked = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const done = (transaction) =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve(undefined);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });

/** Two tables: takes and notes by id, and the sound in slices. */
async function openTables() {
  const request = indexedDB.open(NAME, VERSION);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('takes', { keyPath: 'id' });
    request.result.createObjectStore('notes', { keyPath: 'id' });
    request.result.createObjectStore('slices', { keyPath: ['take_id', 'part', 'index'] });
  };
  const db = await asked(request);
  // Signing out deletes everything, also from another tab.
  db.onversionchange = () => db.close();
  const run = async (table, mode, work) => {
    const transaction = db.transaction(table, mode);
    const finished = done(transaction);
    const result = await work(transaction.objectStore(table));
    await finished;
    return result;
  };
  const slicesOf = (id) => IDBKeyRange.bound([id], [id, []]);
  return {
    all: (table) => run(table, 'readonly', (store) => asked(store.getAll())),
    get: (table, id) => run(table, 'readonly', (store) => asked(store.get(id))),
    put: (table, row) => run(table, 'readwrite', (store) => asked(store.put(row))),
    drop: (table, id) => run(table, 'readwrite', (store) => asked(store.delete(id))),
    slices: (id) => run('slices', 'readonly', (store) => asked(store.getAll(slicesOf(id)))),
    dropSlices: (id) => run('slices', 'readwrite', (store) => asked(store.delete(slicesOf(id)))),
  };
}

/** Private windows of some browsers have no database. Recording still works there, it only does not survive a reload. */
export function memoryTables() {
  const tables = { takes: new Map(), notes: new Map(), slices: new Map() };
  const ofTake = (id) => Array.from(tables.slices).filter(([, row]) => row.take_id === id);
  return {
    all: async (table) => Array.from(tables[table].values()),
    get: async (table, id) => tables[table].get(id),
    put: async (table, row) => {
      tables[table].set(row.id ?? [row.take_id, row.part, row.index].join(), row);
    },
    drop: async (table, id) => {
      tables[table].delete(id);
    },
    slices: async (id) =>
      ofTake(id)
        .map(([, row]) => row)
        .toSorted((a, b) => a.part - b.part || a.index - b.index),
    dropSlices: async (id) => ofTake(id).forEach(([key]) => tables.slices.delete(key)),
  };
}

/** @param {{tables?: Promise<ReturnType<typeof memoryTables>>, now?: () => number}} [options] */
export function createLocalAudio({ tables, now = Date.now } = {}) {
  const ready = tables ?? openTables().catch(memoryTables);
  /** Notes on their way to the disk. @type {Map<string, string>} */
  const pending = new Map();
  const remove = async (id) => {
    const store = await ready;
    await store.dropSlices(id);
    await store.drop('takes', id);
  };
  return {
    /** @param {{owner: string, debateId: string, number: number}} about @returns {Promise<Take>} */
    async begin({ owner, debateId, number }) {
      const take = {
        id: crypto.randomUUID(),
        owner,
        debate_id: debateId,
        number,
        types: [],
        elapsed_ms: 0,
        finished: false,
        turn_id: null,
        created_at: now(),
      };
      await (await ready).put('takes', take);
      return take;
    },
    /** @param {string} id @param {Partial<Take>} changes @returns {Promise<Take | null>} */
    async change(id, changes) {
      const store = await ready;
      const take = await store.get('takes', id);
      if (!take) return null;
      const next = { ...take, ...changes };
      await store.put('takes', next);
      return next;
    },
    /** @param {string} id @param {number} part @param {number} index @param {Blob} sound */
    async add(id, part, index, sound) {
      // Bytes, not a Blob: some versions of Safari lose Blobs in the database.
      const bytes = await sound.arrayBuffer();
      await (await ready).put('slices', { take_id: id, part, index, bytes });
    },
    /** The newest take of a debate, if this person made it. @param {string} owner @param {string} debateId @returns {Promise<Take | null>} */
    async latest(owner, debateId) {
      const takes = await (await ready).all('takes');
      const mine = takes.filter((take) => take.owner === owner && take.debate_id === debateId && take.types.length);
      return mine.toSorted((a, b) => b.created_at - a.created_at)[0] ?? null;
    },
    /** One file for each part. @param {Take} take @returns {Promise<Blob[]>} */
    async parts(take) {
      const slices = await (await ready).slices(take.id);
      return take.types
        .map((type, part) => {
          const bytes = slices.filter((slice) => slice.part === part).map((slice) => slice.bytes);
          return new Blob(bytes, { type });
        })
        .filter((blob) => blob.size > 0);
    },
    remove,
    /** The server has the words now (VOICE-03). @param {string} debateId */
    async removeAll(debateId) {
      for (const take of await (await ready).all('takes')) if (take.debate_id === debateId) await remove(take.id);
    },
    /** Private notes and unsent text. Never sent, never scored. @param {string} id @param {string} text */
    async write(id, text) {
      // Somebody types faster than a slow disk writes. Only the newest words wait, so a reload loses none of them.
      const busy = pending.has(id);
      pending.set(id, text);
      if (busy) return;
      const store = await ready;
      try {
        for (let newest; (newest = pending.get(id)) !== undefined;) {
          if (newest) await store.put('notes', { id, text: newest, created_at: now() });
          else await store.drop('notes', id);
          if (pending.get(id) === newest) break;
        }
      } finally {
        pending.delete(id);
      }
    },
    /** @param {string} id */
    read: async (id) => (await (await ready).get('notes', id))?.text ?? '',
    /** What nobody came back for. */
    async sweep() {
      const store = await ready;
      const old = ({ created_at: at }) => now() - at > KEPT_MS;
      for (const take of (await store.all('takes')).filter(old)) await remove(take.id);
      for (const note of (await store.all('notes')).filter(old)) await store.drop('notes', note.id);
    },
  };
}

/** One for the whole tab, opened when a room needs it. */
let shared = null;
export const localAudio = () => (shared ??= createLocalAudio());
