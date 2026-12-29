import { AppError } from '../../platform/errors.js';
import { userRef } from '../../platform/user-ref.js';
import { createEvaluatorVersions } from '../evaluations/versions.js';
import { createEvaluations } from '../evaluations/service.js';
import { createFairness } from '../evaluations/fairness.js';
import { createProgress } from '../progress/service.js';
import { createMaps } from '../maps/service.js';
import { createRepairs } from '../repairs/service.js';
import { createTranscriptRepository } from '../transcripts/repository.js';
import { createTranscripts } from '../transcripts/service.js';
import { createListener } from '../turns/listen.js';
import { createRecogniser } from '../turns/recognise.js';
import { createTurnRepository } from '../turns/repository.js';
import { createTurns } from '../turns/service.js';
import { createSpending } from '../usage/spending.js';
import { createReplyAudio } from './audio.js';
import { createClosing } from './closing.js';
import { createDiscussions } from './discuss.js';
import { createDuo } from './duo.js';
import { createGroup } from './group.js';
import { createReplies } from './reply.js';
import { createRoom } from './service.js';
import { createSolo } from './solo.js';

const MINUTE_MS = 60_000;
const BATCH = 100;
/** Every try of the transcription queue, waits included. */
const LONGEST_LISTEN_MS = 17 * MINUTE_MS;
const LONGEST_ANSWER_MS = 3 * MINUTE_MS;

/**
 * Everything that happens inside a debate, wired together (PRD 8, 14, 15, 37).
 * @param {any} dependencies
 */
export function createRooms(dependencies) {
  const { db, redis, ai, events, outbox, idempotency, config, product, logger, addEraser } = dependencies;
  const { debates, lifecycle, own, recordings, notifications, evaluationRepository, repairRepository } = dependencies;
  const { users, statistics, practice, quotas, usage, switches, spend, audit, metrics } = dependencies;
  const { limits } = product;
  const turns = createTurnRepository(db);
  const transcripts = createTranscriptRepository(db);
  const refOf = (userId) => userRef(String(userId), config.userRefSecret);
  const recognise = createRecogniser({ recordings, transcripts, usage, ai, refOf });
  const shared = {
    db,
    debates,
    turns,
    transcripts,
    recordings,
    recognise,
    usage,
    spending: createSpending(usage),
    switches,
    spend,
    metrics,
    events,
    ai,
    own,
    refOf,
    lifecycle,
    outbox,
    limits,
    logger,
  };

  const fairness = createFairness({ ...shared, evaluations: evaluationRepository, product });
  const evaluatorVersions = createEvaluatorVersions({ db, evaluations: evaluationRepository, audit, product });
  const evaluations = createEvaluations({
    ...shared,
    versions: evaluatorVersions,
    fairness,
    evaluations: evaluationRepository,
    notifications,
    users,
    statistics,
    practice,
    idempotency,
    product,
  });
  const { hurry } = evaluations;
  const repairs = createRepairs({
    ...shared,
    repairs: repairRepository,
    evaluations: evaluationRepository,
    statistics,
    practice,
    quotas,
    idempotency,
    product,
    hurry,
  });
  const closing = createClosing({ ...shared, evaluations });
  const { conclude } = closing;
  const solo = createSolo({ ...shared, conclude });
  const duo = createDuo({ ...shared, conclude });
  const group = createGroup({ ...shared, conclude, hurry });
  const modes = { solo, duo, group };
  const audio = createReplyAudio({
    redis,
    turns,
    recordings,
    secret: config.mediaSecret,
    origin: config.apiOrigin,
    rules: limits.audio,
  });
  const listener = createListener({ ...shared, modes, hurry });
  const replies = createReplies({ ...shared, duo, audio, slot: product.providers.slots.opponent });
  const [first, second] = product.voices.voices;
  const voices = first && second ? { agent_a: first.key, agent_b: second.key, speed: 1 } : null;
  const { announce } = closing;
  const discussions = createDiscussions({ ...shared, group, audio, conclude, announce, hurry, voices });
  const available = switches.modes;
  const room = createRoom({
    ...shared,
    evaluations,
    audio,
    available,
    hasVoices: voices !== null,
    voicesAreOn: () => switches.voicesAreOn(),
  });

  const forgetThread = (id) =>
    ai.ask({
      path: `/internal/v1/threads/${id}`,
      method: 'DELETE',
      contract: 'thread-deletion',
      requestId: `req_${crypto.randomUUID()}`,
      signal: AbortSignal.timeout(10_000),
    });

  addEraser({ name: 'evaluations', erase: (userId) => evaluationRepository.erase({ user_id: userId }) });
  addEraser({ name: 'transcripts', erase: (userId) => transcripts.erase({ user_id: userId }) });
  addEraser({ name: 'usage_events', erase: (userId) => usage.forget(refOf(userId)) });
  addEraser({
    name: 'debate_threads',
    erase: async (userId) => {
      for (const id of await debates.threads(userId)) await forgetThread(id);
    },
  });

  /** TURN-06: nobody waits for a worker that died. */
  async function sweepTurns() {
    const before = (ms) => new Date(Date.now() - ms);
    const listening = await turns.stuck({ states: ['transcribing'], before: before(LONGEST_LISTEN_MS), limit: BATCH });
    for (const { _id: id } of listening) await listener.fail(id, 'STT_FAILED');
    const states = ['generating_response'];
    for (const turn of await turns.stuck({ states, before: before(LONGEST_ANSWER_MS), limit: BATCH })) {
      if (turn.participant !== 'user') await replies.fail(turn._id, 'PROVIDER_TIMEOUT');
    }
    const upload = before(limits.audio.unsubmitted_hours * 60 * MINUTE_MS);
    for (const { _id: id } of await turns.stuck({ states: ['uploading'], before: upload, limit: BATCH })) {
      await turns.advance(id, ['uploading'], { state: 'cancelled', is_open: false });
    }
  }

  return {
    models: [transcripts.model, usage.model],
    /** What was said, for whoever measures the speaking. */
    said: { turns, transcripts },
    hooks: {
      started: (debate, requestId, session) => modes[debate.mode].started?.(debate, requestId, session),
      resumed: (debate) => modes[debate.mode].resumed?.(debate) ?? {},
      afterResume: (debate, requestId, session) => modes[debate.mode].catchUp?.(debate, requestId, session),
    },
    end: closing.end,
    /** One debate with everything that hangs on it. Each step may run twice. @param {any} debate */
    async remove(debate) {
      const where = { debate_id: debate._id };
      if (debate.mode !== 'solo' && debate.started_at) await forgetThread(debate._id);
      await recordings.erase(where);
      await transcripts.erase(where);
      await evaluationRepository.erase(where);
      await notifications.erase(where);
      await repairRepository.erase(where);
      await evaluationRepository.forgetSource(debate._id);
      await debates.forgetSwitch(debate._id);
      await usage.unlink(debate._id);
      await debates.remove(debate._id);
    },
    services: {
      turns: createTurns({ ...shared, idempotency, modes, hurry }),
      listener,
      replies,
      discussions,
      discussion: group,
      room,
      replyAudio: audio,
      transcripts: createTranscripts({ ...shared, transcripts }),
      evaluations,
      evaluatorVersions,
      fairness,
      repairs,
      maps: createMaps({ evaluations: evaluationRepository, own }),
      progress: createProgress({
        evaluations: evaluationRepository,
        debates,
        repairs: repairRepository,
        rules: limits.scoring,
      }),
      /** @param {any} userId @param {string} id */
      async easier(userId, id) {
        const debate = await own(userId, id);
        if (debate.mode !== 'duo') throw new AppError('BAD_REQUEST', 'Only DUO has a level to lower.');
        return duo.easier(debate);
      },
      /** @param {string} requestId */
      async sweepRooms(requestId) {
        await sweepTurns();
        await group.sweep(requestId, discussions.fail);
        await closing.sweep(requestId);
        await evaluations.sweep(requestId);
        await repairs.sweep();
        await recordings.sweep();
      },
    },
  };
}
