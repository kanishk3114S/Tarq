import { UnrecoverableError } from 'bullmq';
import { AppError } from '../platform/errors.js';

/** Live turns. Phase 0 has one kind, the walking skeleton. */
export async function process({ job, signal, container }) {
  if (job.name !== 'skeleton') throw new UnrecoverableError(`Unknown turn job: ${job.name}`);
  await container.skeleton.run({ id: job.data.resource_id, requestId: job.data.request_id, signal });
}

/** No attempts are left, so tell the person instead of leaving them waiting. */
export async function exhausted({ job, error, container }) {
  await container.skeleton.fail(job.data.resource_id, error instanceof AppError ? error.code : 'SERVICE_UNAVAILABLE');
}
