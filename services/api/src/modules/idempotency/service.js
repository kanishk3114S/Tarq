import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { AppError } from '../../platform/errors.js';
import { idempotencyModel } from './model.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DUPLICATE_KEY = 11000;
const { trusted } = mongoose;

const canonical = (value) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, canonical(value[key])]),
      )
    : Array.isArray(value)
      ? value.map(canonical)
      : value;
const hashOf = (body) =>
  createHash('sha256')
    .update(JSON.stringify(canonical(body)))
    .digest('hex');

/**
 * TURN-02 behaviour for every endpoint that takes an Idempotency-Key.
 * @param {{connection: import('mongoose').Connection, hours: number}} options
 */
export function createIdempotency({ connection, hours }) {
  const Key = idempotencyModel(connection);
  /** What this process is creating right now. */
  const busy = new Map();
  /** @returns {Promise<boolean>} False when the key is already taken. */
  async function createOnce({ id, bodyHash, resourceId, create }) {
    const session = await connection.startSession();
    try {
      await session.withTransaction(async () => {
        const expires = new Date(Date.now() + hours * 60 * 60 * 1000);
        await Key.create([{ _id: id, body_hash: bodyHash, resource_id: resourceId, expires_at: expires }], { session });
        await create(session);
      });
      return true;
    } catch (error) {
      if (error?.code !== DUPLICATE_KEY || error.keyValue?._id !== id) throw error;
      return false;
    } finally {
      await session.endSession();
    }
  }
  return {
    model: Key,
    /**
     * Run `create` once per key, in one transaction with the key itself.
     * @param {{scope: string, key: unknown, body: object, resourceId: string, create: (session: import('mongoose').ClientSession) => Promise<void>}} request
     * @returns {Promise<{resourceId: string, replayed: boolean}>}
     */
    async once({ scope, key, body, resourceId, create }) {
      if (typeof key !== 'string' || !UUID.test(key)) {
        throw new AppError('VALIDATION_ERROR', 'This request needs an Idempotency-Key.', {
          details: [{ field: 'Idempotency-Key', issue: 'invalid_uuid' }],
        });
      }
      const id = `${scope}:${key.toLowerCase()}`;
      const bodyHash = hashOf(body);
      // A second press waits for the first and then reads what it made. Two transactions for one key only make each other
      // start over. In two processes that can still happen, and it ends the same way.
      const first = busy.get(id);
      if (first) await first.catch(() => {});
      if (!first || !(await Key.exists({ _id: id }))) {
        const mine = createOnce({ id, bodyHash, resourceId, create });
        busy.set(id, mine);
        try {
          if (await mine) return { resourceId, replayed: false };
        } finally {
          if (busy.get(id) === mine) busy.delete(id);
        }
      }
      const existing = await Key.findById(id).lean();
      if (!existing) throw new AppError('SERVICE_UNAVAILABLE', 'Try that again.', { retryable: true });
      if (existing.body_hash !== bodyHash) {
        throw new AppError('IDEMPOTENCY_MISMATCH', 'This key was already used for a different request.');
      }
      return { resourceId: existing.resource_id, replayed: true };
    },
    /** Remove every key of a scope that starts like this. @param {string} prefix Our own text, never a client's. */
    erase: (prefix) => Key.deleteMany({ _id: trusted({ $gte: prefix, $lt: `${prefix}\uffff` }) }),
  };
}
