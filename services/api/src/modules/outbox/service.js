import { assertContract } from '../../platform/contracts.js';

const LEASE_MS = 10_000;
const BATCH = 50;
/** BullMQ refuses colons in job ids, so parts are joined with dots: `eval.{debate_id}.{attempt}.{evaluator_version}`. */
const JOB_ID = /^[a-z][\w-]*(\.[\w-]+)+$/;

/**
 * JOB-06. A state change and its job are written in one transaction, then relayed to the queue.
 * Relaying twice is harmless because job ids are deterministic (JOB-01).
 * @param {{
 *   repository: ReturnType<typeof import('./repository.js').createOutboxRepository>,
 *   queues: Record<string, import('bullmq').Queue>,
 *   logger: import('pino').Logger,
 * }} dependencies
 */
export function createOutbox({ repository, queues, logger }) {
  let running = null;
  let askedAgain = false;
  async function sendAll() {
    let sent = 0;
    while (sent < BATCH) {
      const row = await repository.claimNext(LEASE_MS);
      if (!row) break;
      await queues[row.queue].add(row.name, row.payload, { jobId: row.job_id });
      // An encrypted message has no reason to stay once the queue has it.
      await (row.payload.sealed ? repository.remove(row._id) : repository.markSent(row._id));
      logger.info({ event: 'outbox.sent', queue: row.queue, job_id: row.job_id, request_id: row.payload.request_id });
      sent += 1;
    }
    return sent;
  }
  return {
    /** @param {{queue: string, name: string, job_id: string, payload: object}} row @param {import('mongoose').ClientSession} session */
    async add(row, session) {
      if (!JOB_ID.test(row.job_id)) throw new Error('A job id must be parts joined with dots');
      assertContract('job-payload', row.payload);
      await repository.add(row, session);
    },
    /**
     * Send waiting rows. One at a time in this process: many at once only fight over the same oldest row. Whoever asks
     * while it runs gets another look after it, because their row may have come too late for this one.
     * @returns {Promise<number>} How many were sent.
     */
    relay() {
      if (running) {
        askedAgain = true;
        return running;
      }
      running = (async () => {
        let sent = 0;
        try {
          do {
            askedAgain = false;
            sent += await sendAll();
          } while (askedAgain);
        } finally {
          running = null;
        }
        return sent;
      })();
      return running;
    },
  };
}
