/** Codes and notices. The payload is encrypted, so nothing here may log the job's data. */
export async function process({ job, container }) {
  await container.mailer.deliver(job.data);
}

/** Failed jobs stay for 14 days (JOB-05). The message itself does not. */
export async function exhausted({ job }) {
  const { request_id: requestId, resource_id: resourceId } = job.data;
  await job.updateData({ request_id: requestId, resource_id: resourceId });
}
