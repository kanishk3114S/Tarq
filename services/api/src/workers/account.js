/** Deletes accounts whose waiting time is over. */
export async function process({ job, container }) {
  await container.account.runDeletion(job.data);
}
