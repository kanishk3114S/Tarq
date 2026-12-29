import { createQuotaRepository } from '../quotas/repository.js';
import { createQuotas } from '../quotas/service.js';
import { createTopicRepository } from '../topics/repository.js';
import { createTopicService } from '../topics/service.js';
import { createDashboard } from '../dashboard/service.js';
import { createTopicEditor } from '../topics/editor.js';
import { createHistory } from './history.js';
import { createLifecycle } from './lifecycle.js';
import { createDebateRepository } from './repository.js';
import { createEvaluationRepository } from '../evaluations/repository.js';
import { createReminders } from '../notifications/reminders.js';
import { createPractice } from '../practice/service.js';
import { createRepairRepository } from '../repairs/repository.js';
import { createSpeech } from '../speech/service.js';
import { createStatistics } from '../statistics/service.js';
import { createRooms } from '../rooms/index.js';
import { createDebateService } from './service.js';
import { createSweeper } from './sweeper.js';

/** Topics, quotas and debates, wired together (PRD 8, 13, 17). */
export function createDebates(dependencies) {
  const { db, ai, idempotency, config, product, logger, addEraser, audit, switches, spend } = dependencies;
  const { limits, quotas: quotaConfig } = product;
  const debates = createDebateRepository(db);
  const topicRepository = createTopicRepository(db);
  const quotaRepository = createQuotaRepository(db);
  const quotas = createQuotas({ quotas: quotaRepository, daily: quotaConfig.daily });
  const lifecycle = createLifecycle({ db, debates, logger });
  const topics = createTopicService({
    topics: topicRepository,
    quotas,
    ai,
    secret: config.payloadSecret,
    refSecret: config.userRefSecret,
    limits,
    recentTopicIds: debates.recentTopicIds,
    isProduction: config.isProduction,
    switches,
    spend,
    logger,
  });
  const evaluationRepository = createEvaluationRepository(db);
  const repairRepository = createRepairRepository(db);
  const numbers = { db, debates, evaluations: evaluationRepository, repairs: repairRepository, logger };
  const statistics = createStatistics(numbers);
  const { users, notifications } = dependencies;
  const practice = createPractice({ ...numbers, topics: topicRepository, users, statistics, audit, limits });
  const remind = createReminders({ users, debates, notifications, practice, rules: limits.notifications });
  const hooks = {};
  const voices = product.voices.voices.map(({ key }) => key);
  const parts = { db, debates, lifecycle, topics, quotas, idempotency, limits, voices, hooks, switches, spend };
  const service = createDebateService(parts);
  addEraser({ name: 'quota_counters', erase: quotas.erase });
  addEraser({ name: 'idempotency_keys', erase: (userId) => idempotency.erase(`${userId}:`) });
  addEraser({ name: 'debates', erase: debates.erase });
  addEraser({ name: 'user_statistics', erase: statistics.erase });
  addEraser({ name: 'achievements', erase: practice.erase });
  addEraser({ name: 'repairs', erase: (userId) => repairRepository.erase({ user_id: userId }) });
  // After `debates`, so what hangs on a debate is erased before the debate itself.
  const rooms = createRooms({
    ...dependencies,
    debates,
    lifecycle,
    own: service.own,
    evaluationRepository,
    repairRepository,
    statistics,
    practice,
    quotas,
  });
  Object.assign(hooks, rooms.hooks, { scoresChanged: (userId) => statistics.refresh(userId) });
  /** Written down first: a crash in between only means that it is written down twice. */
  const removeDebate = async (debate) => {
    await dependencies.ledger.noteDebate(debate._id);
    await rooms.remove(debate);
  };
  return {
    support: { debates, evaluations: evaluationRepository, turns: rooms.said.turns },
    models: [
      ...rooms.models,
      ...debates.models,
      ...evaluationRepository.models,
      ...practice.models,
      repairRepository.model,
      statistics.model,
      topicRepository.model,
      quotaRepository.model,
    ],
    services: {
      topics,
      topicEditor: createTopicEditor({ db, topics: topicRepository, audit, limits: limits.api }),
      quotas,
      statistics,
      practice,
      remind,
      ...rooms.services,
      speech: createSpeech({ debates, ...rooms.said }),
      debates: { ...service, end: rooms.end },
      dashboard: createDashboard({
        debates,
        evaluations: evaluationRepository,
        repairs: repairRepository,
        progress: rooms.services.progress,
        practice,
        setup: service.setup,
        needed: limits.scoring.skill_min_scores,
        modes: switches.modes,
        logger,
      }),
      history: createHistory({ debates, limits: limits.api }),
      sweepDebates: createSweeper({ debates, lifecycle, rules: limits.lifecycle, remove: removeDebate, logger }),
      /** For a restored backup. @param {string} id @returns {Promise<boolean>} False when it is not there. */
      async removeDebateAgain(id) {
        const debate = await debates.get(id);
        if (debate) await rooms.remove(debate);
        return Boolean(debate);
      },
    },
  };
}
