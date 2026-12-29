import { UnrecoverableError } from 'bullmq';
import { AppError } from '../platform/errors.js';

/** What somebody is waiting for right now, by the name of the job. `skeleton` proves the wiring (Phase 0). */
const SERVICES = {
  skeleton: 'skeleton',
  listen: 'listener',
  reply: 'replies',
  discuss: 'discussions',
  repair: 'repairs',
};

/** Live turns. */
export async function process({ job, signal, container }) {
  const service = SERVICES[job.name];
  if (!service) throw new UnrecoverableError(`Unknown turn job: ${job.name}`);
  await container[service].run({ id: job.data.resource_id, requestId: job.data.request_id, signal });
}

/** No attempts are left, so tell the person instead of leaving them waiting. */
export async function exhausted({ job, error, container }) {
  const code = error instanceof AppError ? error.code : 'SERVICE_UNAVAILABLE';
  await container[SERVICES[job.name]]?.fail(job.data.resource_id, code);
}
