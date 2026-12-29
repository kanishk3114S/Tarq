/** Makes the copies people asked for (PRD 53.4), and deletes accounts whose waiting time is over (PRD 53.5). */
export async function process({ job, signal, container }) {
  if (job.name === 'export') return container.exports.run(job.data, signal);
  return container.account.runDeletion(job.data);
}

/** A deletion is queued again by the sweep. A copy is not: the person sees that it failed and asks again. */
export const exhausted = ({ job, container }) =>
  job.name === 'export' ? container.exports.fail(job.data.resource_id) : undefined;
