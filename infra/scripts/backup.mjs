/**
 * A copy of a MongoDB database at one moment, for the restore drill. The files are what `mongodump` writes: one BSON file
 * for each collection. A real deployment uses the backups of its database host (docs/runbooks/backup-restore.md).
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const BATCH = 500;

/** Every row as it is stored, in the order of its id. @param {any} collection @param {any} [session] @param {(row: Buffer) => void} [seen] */
async function* rowsOf(collection, session, seen = () => {}) {
  for await (const row of collection.find({}, { raw: true, session }).sort({ _id: 1 })) {
    seen(row);
    yield row;
  }
}

/** Rows, bytes and a checksum of each collection. @param {any} db @returns {Promise<Record<string, {rows: number, bytes: number, sha256: string}>>} */
export async function fingerprint(db) {
  const found = {};
  for (const { name } of await db.listCollections({ type: 'collection' }).toArray()) {
    const hash = createHash('sha256');
    const facts = { rows: 0, bytes: 0 };
    for await (const row of rowsOf(db.collection(name))) {
      hash.update(row);
      facts.rows += 1;
      facts.bytes += row.length;
    }
    found[name] = { ...facts, sha256: hash.digest('hex') };
  }
  return found;
}

/** All collections at the same moment, however long it takes to write them. @param {any} client @param {any} db @param {string} folder */
export async function backup(client, db, folder) {
  const session = client.startSession({ snapshot: true });
  const manifest = { at: new Date().toISOString(), collections: {} };
  try {
    for (const { name } of await db.listCollections({ type: 'collection' }).toArray()) {
      const hash = createHash('sha256');
      const facts = { rows: 0, bytes: 0 };
      const seen = (row) => {
        hash.update(row);
        facts.rows += 1;
        facts.bytes += row.length;
      };
      const rows = Readable.from(rowsOf(db.collection(name), session, seen));
      await pipeline(rows, createGzip(), createWriteStream(join(folder, `${name}.bson.gz`)));
      manifest.collections[name] = { ...facts, sha256: hash.digest('hex') };
    }
  } finally {
    await session.endSession();
  }
  writeFileSync(join(folder, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

/** Only into an empty database. @param {any} db @param {string} folder @param {any} bson */
export async function restore(db, folder, bson) {
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8'));
  if ((await db.listCollections().toArray()).length)
    throw new Error('This database is not empty. Restore into a new one.');
  for (const name of Object.keys(manifest.collections)) {
    const collection = db.collection(name);
    let rest = Buffer.alloc(0);
    let rows = [];
    const save = async () => {
      if (rows.length) await collection.insertMany(rows, { ordered: false });
      rows = [];
    };
    for await (const chunk of createReadStream(join(folder, `${name}.bson.gz`)).pipe(createGunzip())) {
      rest = Buffer.concat([rest, chunk]);
      // A BSON document starts with its own length.
      while (rest.length >= 4 && rest.length >= rest.readInt32LE(0)) {
        const size = rest.readInt32LE(0);
        rows.push(bson.deserialize(rest.subarray(0, size), { promoteValues: false }));
        rest = rest.subarray(size);
        if (rows.length === BATCH) await save();
      }
    }
    await save();
  }
  return manifest;
}
