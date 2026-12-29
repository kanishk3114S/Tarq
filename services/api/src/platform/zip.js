import { open } from 'node:fs/promises';
import { crc32, deflateRawSync } from 'node:zlib';

const STORED = 0;
const DEFLATED = 8;
/** File names are UTF-8. */
const FLAGS = 0x0800;
const VERSION = 20;
/** The largest numbers of the plain format. Nothing here comes near them, and the caller's own limits end sooner. */
const MAX_BYTES = 0xffffffff;
const MAX_FILES = 0xffff;
/** 1 January 1980, the first day the format knows. When it was made stands inside, in words. */
const DATE = 0x0021;
const SAFE_NAME = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/;

/**
 * Writes a zip file one entry at a time, so a long archive never has to fit in memory.
 * @param {string} path Must not exist yet.
 */
export async function createZip(path) {
  const file = await open(path, 'wx', 0o600);
  const entries = [];
  let offset = 0;
  const write = async (bytes) => {
    if (offset + bytes.length > MAX_BYTES) throw new RangeError('The archive is too large');
    await file.write(bytes);
    offset += bytes.length;
  };
  return {
    /** @param {string} name Our own, never a person's. @param {Buffer} body @param {{compress?: boolean}} [options] */
    async add(name, body, { compress = true } = {}) {
      if (!SAFE_NAME.test(name)) throw new TypeError('Not a safe file name');
      if (entries.length >= MAX_FILES) throw new RangeError('Too many files');
      const packed = compress ? deflateRawSync(body) : body;
      const title = Buffer.from(name);
      const common = Buffer.alloc(26);
      common.writeUInt16LE(VERSION, 0);
      common.writeUInt16LE(FLAGS, 2);
      common.writeUInt16LE(compress ? DEFLATED : STORED, 4);
      common.writeUInt16LE(DATE, 8);
      common.writeUInt32LE(crc32(body), 10);
      common.writeUInt32LE(packed.length, 14);
      common.writeUInt32LE(body.length, 18);
      common.writeUInt16LE(title.length, 22);
      entries.push({ common, title, offset });
      await write(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), common, title]));
      await write(packed);
    },
    /** The list of files at the end. @returns {Promise<number>} The size in bytes. */
    async finish() {
      const start = offset;
      for (const { common, title, offset: at } of entries) {
        const rest = Buffer.alloc(14);
        rest.writeUInt32LE(at, 10);
        await write(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, rest, title]));
      }
      const end = Buffer.alloc(18);
      end.writeUInt16LE(entries.length, 4);
      end.writeUInt16LE(entries.length, 6);
      end.writeUInt32LE(offset - start, 8);
      end.writeUInt32LE(start, 12);
      await write(Buffer.concat([Buffer.from('PK\x05\x06', 'latin1'), end]));
      await file.close();
      return offset;
    },
    /** Closes the file whatever happened. */
    abandon: () => file.close().catch(() => {}),
  };
}
