/** Reports (PRD 43.1). */
export const process = ({ job, signal, container }) =>
  container.evaluations.run({ id: job.data.resource_id, requestId: job.data.request_id, signal });
/** The words are safe and two more tries come by themselves (PRD 39). */
export const exhausted = ({ job, container }) => container.evaluations.fail(job.data.resource_id, job.data.request_id);
