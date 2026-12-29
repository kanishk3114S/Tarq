/** The copy of a kept recording that plays in every browser (STORE-02). Without one the original is played. */
export const process = ({ job, signal, container }) =>
  container.recordings.makeCopy({ id: job.data.resource_id, requestId: job.data.request_id, signal });
