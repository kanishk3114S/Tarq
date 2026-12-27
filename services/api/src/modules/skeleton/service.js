import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { userRef } from '../../platform/user-ref.js';

export const SENTENCE_COUNT = 3;
const OVERDUE_MS = 5 * 60 * 1000;
const SWEEP_LIMIT = 100;
const VISITOR = 'skeleton-visitor';
const JOB_ID = /^skj_[0-9a-f]{32}$/;

const present = (job) => ({
  job_id: job._id,
  status: job.status,
  sentences: job.sentences.map(({ index, text }) => ({ index, text })),
  error_code: job.error_code,
  attempts: job.attempts,
  created_at: job.created_at.toISOString(),
  updated_at: job.updated_at.toISOString(),
});

/**
 * The Phase 0 walking skeleton: browser, api, queue, worker, Python, and back through live events.
 * It has the same shape as a real turn, so the hard parts are proven before any feature exists.
 */
export function createSkeletonService({ repository, idempotency, outbox, events, ai, logger, userRefSecret }) {
  const finished = (job) => job.status === 'completed' || job.status === 'failed';

  async function get(id) {
    const job = JOB_ID.test(id) ? await repository.find(id) : null;
    if (!job) throw new AppError('NOT_FOUND', "We couldn't find that run.");
    return present(job);
  }

  const publishSentence = (id, { index, text }) =>
    events.publishOnce(id, `sentence:${index}`, 'reply.delta', { turn_id: id, index, text });

  const publishStage = (id) =>
    events.publishOnce(id, 'stage:generating_response', 'turn.stage', {
      turn_id: id,
      stage: 'generating_response',
      started_at: new Date().toISOString(),
    });

  const publishEnd = ({ _id: id, status, error_code: code }) =>
    status === 'failed'
      ? events.publishOnce(id, 'end', 'turn.failed', { turn_id: id, code, retryable: true })
      : events.publishOnce(id, 'end', 'done', { turn_id: id });

  async function fail(id, code) {
    await repository.fail(id, code);
    const job = await repository.find(id);
    if (job?.status === 'failed') await publishEnd(job);
  }

  /** Bring live events level with the saved record. Safe to repeat, and closes a crash between saving and publishing. */
  async function publishSaved(job) {
    await publishStage(job._id);
    for (const sentence of job.sentences) await publishSentence(job._id, sentence);
    if (finished(job)) await publishEnd(job);
  }

  return {
    get,
    snapshot: async (id) => {
      const job = await get(id);
      return { data: { job }, terminal: finished(job) };
    },

    /** @param {{idempotencyKey: unknown, body: {pace?: string}, requestId: string}} input */
    async create({ idempotencyKey, body, requestId }) {
      const pace = body.pace ?? 'normal';
      const id = newResourceId('skj');
      const { resourceId, replayed } = await idempotency.once({
        scope: 'skeleton',
        key: idempotencyKey,
        body: { pace },
        resourceId: id,
        create: async (session) => {
          await repository.create({ id, pace }, session);
          await outbox.add(
            {
              queue: 'turn',
              name: 'skeleton',
              job_id: `skeleton.${id}`,
              payload: { request_id: requestId, resource_id: id },
            },
            session,
          );
        },
      });
      // The worker relays too, so a failure here only means a slower start.
      if (!replayed)
        outbox
          .relay()
          .catch((error) => logger.warn({ event: 'outbox.relay_failed', request_id: requestId, err: error }));
      return { job: await get(resourceId), replayed };
    },

    /**
     * Run or resume one job (JOB-03): check, work, save, publish, complete. Every step is safe to repeat.
     * @param {{id: string, requestId: string, signal: AbortSignal}} input
     */
    async run({ id, requestId, signal }) {
      const job = (await repository.start(id)) ?? (await repository.find(id));
      if (!job) return;
      await publishSaved(job);
      if (finished(job)) return;

      let next = job.sentences.length;
      if (next < SENTENCE_COUNT) {
        const lines = ai.stream({
          path: '/internal/v1/skeleton/stream',
          contract: 'ndjson-skeleton',
          requestId,
          signal,
          body: { job_id: id, user_ref: userRef(VISITOR, userRefSecret), pace: job.pace, resume_from_index: next },
        });
        for await (const line of lines) {
          if (line.type === 'error')
            throw new AppError(line.code, 'The reply stopped early.', { retryable: line.retryable });
          if (line.type !== 'reply.sentence') continue;
          if (line.index !== next) throw new Error(`Expected sentence ${next}, received ${line.index}`);
          const sentence = { index: line.index, text: line.text };
          await repository.addSentence(id, sentence); // FLOW-01: saved first,
          await publishSentence(id, sentence); //        published second.
          logger.info({ event: 'skeleton.sentence_saved', request_id: requestId, turn_id: id, index: next });
          next += 1;
        }
      }
      if (next !== SENTENCE_COUNT) throw new AppError('LLM_FAILED', 'The reply stopped early.', { retryable: true });
      await repository.complete(id, SENTENCE_COUNT);
      await publishEnd({ _id: id, status: 'completed' });
    },

    fail,

    /** TURN-06: close jobs whose worker died and never came back. */
    async sweep() {
      const overdue = await repository.findOverdue(new Date(Date.now() - OVERDUE_MS), SWEEP_LIMIT);
      for (const { _id: id } of overdue) await fail(id, 'SERVICE_UNAVAILABLE');
      return overdue.length;
    },
  };
}
