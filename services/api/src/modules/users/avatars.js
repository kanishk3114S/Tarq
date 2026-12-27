import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { AppError } from '../../platform/errors.js';

export const AVATAR_SIZES = [256, 64];
const FORMATS = new Set(['jpeg', 'png', 'webp']);
const MAX_PIXELS = 40_000_000;
const QUALITY = 82;

const unreadable = (cause) =>
  new AppError('VALIDATION_ERROR', 'Use a JPEG, PNG or WebP picture.', {
    details: [{ field: 'avatar', issue: 'picture_format' }],
    cause,
  });

/**
 * Draw the picture again at our sizes. That drops everything hidden in the file, such as where it was taken (PROF-02).
 * The real format is read from the bytes: a name or a header proves nothing.
 * @param {Buffer} bytes
 */
export async function drawAvatars(bytes) {
  try {
    const image = sharp(bytes, { limitInputPixels: MAX_PIXELS, failOn: 'error', autoOrient: true });
    const { format } = await image.metadata();
    if (!FORMATS.has(format)) throw new Error(`Refused format: ${format}`);
    return await Promise.all(
      AVATAR_SIZES.map((size) =>
        image.clone().resize(size, size, { fit: 'cover' }).webp({ quality: QUALITY }).toBuffer(),
      ),
    );
  } catch (cause) {
    throw unreadable(cause);
  }
}

/** @param {{users: any, storage: any, logger: import('pino').Logger}} dependencies */
export function createAvatars({ users, storage, logger }) {
  const objects = (key) => AVATAR_SIZES.map((size) => `${key}-${size}.webp`);
  const remove = (key) => Promise.all(objects(key).map((name) => storage.remove(name)));
  /** An old picture nobody can reach is not worth failing for: it goes with the account. */
  const removeQuietly = async (key) => {
    try {
      await remove(key);
    } catch (error) {
      logger.warn({ event: 'avatar.remove_failed', err: error });
    }
  };
  return {
    /** @param {any} user @param {unknown} bytes */
    async save(user, bytes) {
      if (!Buffer.isBuffer(bytes) || bytes.length === 0) throw unreadable(new Error('No picture bytes'));
      const pictures = await drawAvatars(bytes);
      const key = `avatars/${user._id}/${randomBytes(16).toString('hex')}`;
      await Promise.all(objects(key).map((name, index) => storage.put(name, pictures[index], 'image/webp')));
      const saved = await users.update(user._id, { avatar_key: key });
      if (user.avatar_key) await removeQuietly(user.avatar_key);
      return saved;
    },
    /** @param {any} user */
    async clear(user) {
      if (!user.avatar_key) return user;
      const saved = await users.update(user._id, { avatar_key: null });
      await removeQuietly(user.avatar_key);
      return saved;
    },
    /** @param {any} user @param {number} size @returns {Promise<Buffer>} */
    async read(user, size) {
      if (!user.avatar_key || !AVATAR_SIZES.includes(size)) throw new AppError('NOT_FOUND', "We couldn't find that.");
      return storage.get(`${user.avatar_key}-${size}.webp`);
    },
    /** Every picture of this person, also ones a failed request left behind. @param {any} userId */
    erase: (userId) => storage.removeFolder(`avatars/${userId}/`),
  };
}
