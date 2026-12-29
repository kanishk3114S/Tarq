import { UnrecoverableError } from 'bullmq';
import { AppError } from '../platform/errors.js';

const codeOf = (error) => (error instanceof AppError ? error.code : 'STT_FAILED');

/** SOLO speeches. They may take minutes, so they never stand in the way of a live turn. */
export async function process({ job, signal, container }) {
  if (job.name !== 'listen') throw new UnrecoverableError(`Unknown transcription job: ${job.name}`);
  await container.listener.run({ id: job.data.resource_id, requestId: job.data.request_id, signal });
}
export const exhausted = ({ job, error, container }) => container.listener.fail(job.data.resource_id, codeOf(error));
