import mongoose from 'mongoose';
import { outboxModel } from './model.js';

/** @param {import('mongoose').Connection} connection */
export function createOutboxRepository(connection) {
  const Outbox = outboxModel(connection);
  return {
    model: Outbox,
    /** @param {{queue: string, name: string, job_id: string, payload: object}} row @param {import('mongoose').ClientSession} session */
    add: (row, session) => Outbox.create([{ ...row, claimed_until: new Date(0) }], { session }),
    /** Claim the oldest unsent row, so two relays never hold the same one. @param {number} leaseMs */
    claimNext: (leaseMs) =>
      Outbox.findOneAndUpdate(
        { sent_at: null, claimed_until: mongoose.trusted({ $lt: new Date() }) },
        { claimed_until: new Date(Date.now() + leaseMs) },
        { sort: { created_at: 1 }, returnDocument: 'after' },
      ).lean(),
    /** @param {import('mongoose').Types.ObjectId} id */
    markSent: (id) => Outbox.updateOne({ _id: id }, { sent_at: new Date() }),
    /** @param {import('mongoose').Types.ObjectId} id */
    remove: (id) => Outbox.deleteOne({ _id: id }),
  };
}
