import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { QUEUE_NAMES } from '../../platform/queues.js';

const PER_QUEUE = 50;
const CODE = /^[A-Z][A-Z_]{2,40}$/;
const missing = () => new AppError('NOT_FOUND', 'That job is not on the list any more.');

/**
 * JOB-05: jobs that gave up, for 14 days. Ids and codes only. The message of an error and the content of a job can
 * hold anything, so neither leaves this module.
 * @param {{db: any, queues: any, audit: any, keptDays: number}} dependencies
 */
export function createJobs({ db, queues, audit, keptDays }) {
  const present = (queue, job) => ({
    queue,
    id: job.id,
    name: job.name,
    attempts: job.attemptsMade,
    code: CODE.test(job.progress?.code ?? '') ? job.progress.code : 'INTERNAL_ERROR',
    resource_id: typeof job.data.resource_id === 'string' ? job.data.resource_id : null,
    request_id: typeof job.data.request_id === 'string' ? job.data.request_id : null,
    failed_at: job.finishedOn ? new Date(job.finishedOn).toISOString() : null,
  });

  async function list() {
    const parts = await Promise.all(
      QUEUE_NAMES.map(async (name) => {
        const [counts, failed] = await Promise.all([
          queues[name].getJobCounts('waiting', 'prioritized', 'active', 'delayed', 'failed'),
          queues[name].getFailed(0, PER_QUEUE - 1),
        ]);
        const { waiting, prioritized, active, delayed, failed: count } = counts;
        return {
          queue: { name, waiting: waiting + prioritized, active, delayed, failed: count },
          jobs: failed.filter(Boolean).map((job) => present(name, job)),
        };
      }),
    );
    return {
      kept_days: keptDays,
      queues: parts.map(({ queue }) => queue),
      jobs: parts.flatMap(({ jobs }) => jobs).toSorted((a, b) => (b.failed_at ?? '').localeCompare(a.failed_at ?? '')),
    };
  }

  /** The entry is written first: what cannot be written down is not done. */
  async function change(actor, action, { queue, id, reason = null }, requestId) {
    const job = QUEUE_NAMES.includes(queue) ? await queues[queue].getJob(id) : null;
    if (!job || !(await job.isFailed())) throw missing();
    const { code, name, attempts } = present(queue, job);
    await inTransaction(db, (session) =>
      audit.add(
        {
          actor_id: actor._id,
          action: `job.${action}`,
          target_type: 'job',
          target_id: `${queue}:${id}`,
          before: { name, code, attempts },
          after: reason === null ? null : { reason },
          request_id: requestId,
        },
        session,
      ),
    );
    await (action === 'retry' ? job.retry('failed') : job.remove());
    return list();
  }

  return {
    list,
    /** @param {any} actor @param {{queue: string, id: string}} job @param {string} requestId */
    retry: (actor, job, requestId) => change(actor, 'retry', job, requestId),
    /** @param {any} actor @param {{queue: string, id: string, reason: string}} job @param {string} requestId */
    discard: (actor, job, requestId) => change(actor, 'discard', job, requestId),
  };
}
