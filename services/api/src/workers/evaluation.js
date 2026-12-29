import { UnrecoverableError } from 'bullmq';

/** Reports (PRD 43.1), and how fairly somebody represented their own earlier side (PRD 23.3). */
const SERVICES = { evaluate: 'evaluations', fairness: 'fairness' };

/** @param {{job: any, signal: AbortSignal, container: any}} work */
export async function process({ job, signal, container }) {
  const service = SERVICES[job.name];
  if (!service) throw new UnrecoverableError(`Unknown evaluation job: ${job.name}`);
  await container[service].run({ id: job.data.resource_id, requestId: job.data.request_id, signal });
}
/** The words are safe. Two more tries at a report come by themselves (PRD 39). */
export const exhausted = ({ job, container }) =>
  container[SERVICES[job.name]]?.fail(job.data.resource_id, job.data.request_id);
