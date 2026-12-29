import { createQuotaRepository } from '../quotas/repository.js';
import { createQuotas } from '../quotas/service.js';
import { createTopicRepository } from '../topics/repository.js';
import { createTopicService } from '../topics/service.js';
import { createAuditRepository } from '../audit/repository.js';
import { createDashboard } from '../dashboard/service.js';
import { createTopicEditor } from '../topics/editor.js';
import { createHistory } from './history.js';
import { createLifecycle } from './lifecycle.js';
import { createDebateRepository } from './repository.js';
import { createRooms } from '../rooms/index.js';
import { createDebateService } from './service.js';
import { createSweeper } from './sweeper.js';

/** Topics, quotas and debates, wired together (PRD 8, 13, 17). */
export function createDebates(dependencies) {
  const { db, ai, idempotency, config, product, logger, addEraser } = dependencies;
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
    logger,
  });
  const audit = createAuditRepository(db);
  const hooks = {};
  const voices = product.voices.voices.map(({ key }) => key);
  const parts = { db, debates, lifecycle, topics, quotas, idempotency, limits, voices, hooks };
  const service = createDebateService(parts);
  addEraser({ name: 'quota_counters', erase: quotas.erase });
  addEraser({ name: 'idempotency_keys', erase: (userId) => idempotency.erase(`${userId}:`) });
  addEraser({ name: 'debates', erase: debates.erase });
  // After `debates`, so what hangs on a debate is erased before the debate itself.
  const rooms = createRooms({ ...dependencies, debates, lifecycle, own: service.own });
  Object.assign(hooks, rooms.hooks);
  return {
    models: [...rooms.models, ...debates.models, topicRepository.model, quotaRepository.model, audit.model],
    services: {
      topics,
      topicEditor: createTopicEditor({ db, topics: topicRepository, audit, limits: limits.api }),
      quotas,
      ...rooms.services,
      debates: { ...service, end: rooms.end },
      dashboard: createDashboard({
        debates,
        setup: service.setup,
        needed: limits.scoring.skill_min_scores,
        modes: limits.lifecycle.available_modes,
        logger,
      }),
      history: createHistory({ debates, limits: limits.api }),
      sweepDebates: createSweeper({ debates, lifecycle, rules: limits.lifecycle, remove: rooms.remove, logger }),
    },
  };
}
