import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createZip } from '../../platform/zip.js';
import { collect } from './collect.js';
import { pageOf } from './page.js';

const ENDINGS = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
};
const FORMAT = 1;

/**
 * Builds the whole copy in a private temporary folder, hands it over, and leaves nothing behind (PRD 53.4).
 * @template T
 * @param {{db: import('mongoose').Connection, storage: any, userId: any, maxAudioBytes: number, signal: AbortSignal}} options
 * @param {(file: {path: string, size: number, recordings: number, leftOut: number}) => Promise<T>} use
 * @returns {Promise<T | null>} Null when there is no such person any more.
 */
export async function withArchive({ db, storage, userId, maxAudioBytes, signal }, use) {
  const found = await collect(db, userId);
  if (!found) return null;
  const folder = await mkdtemp(join(tmpdir(), 'tarq-export-'));
  const path = join(folder, 'copy.zip');
  let zip;
  try {
    zip = await createZip(path);
    const files = new Map();
    let used = 0;
    for (const { id, object_key: key, mime_type: type, size } of found.sounds) {
      signal.throwIfAborted();
      if (used + size > maxAudioBytes) continue;
      // Deleted a moment ago: the person does not want it any more.
      if (!(await storage.head(key))) continue;
      const name = `recordings/${id}.${ENDINGS[type] ?? 'bin'}`;
      await zip.add(name, await storage.get(key), { compress: false });
      files.set(id, name);
      used += size;
    }
    const madeAt = new Date();
    const leftOut = found.sounds.length - files.size;
    const recordings = found.data.recordings.map((row) => ({ ...row, file: files.get(row.id) ?? null }));
    const data = { format: FORMAT, made_at: madeAt, ...found.data, recordings };
    await zip.add('data.json', Buffer.from(JSON.stringify(data, null, 2)));
    await zip.add('index.html', Buffer.from(pageOf(found.data, files, { madeAt, leftOut })));
    const size = await zip.finish();
    return await use({ path, size, recordings: files.size, leftOut });
  } finally {
    await zip?.abandon();
    await rm(folder, { recursive: true, force: true });
  }
}
