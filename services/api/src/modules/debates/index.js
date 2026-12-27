import { createQuotaRepository } from '../quotas/repository.js';
import { createQuotas } from '../quotas/service.js';
import { createTopicRepository } from '../topics/repository.js';
import { createTopicService } from '../topics/service.js';
import { createHistory } from './history.js';
import { createLifecycle } from './lifecycle.js';
import { createDebateRepository } from './repository.js';
import { createDebateService } from './service.js';
import { createSweeper } from './sweeper.js';

/** Topics, quotas and debates, wired together (PRD 8, 13, 17). */
export function createDebates({ db, ai, idempotency, config, product, logger, addEraser }) {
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
  addEraser({ name: 'quota_counters', erase: quotas.erase });
  addEraser({ name: 'idempotency_keys', erase: (userId) => idempotency.erase(`${userId}:`) });
  addEraser({ name: 'debates', erase: debates.erase });
  return {
    models: [...debates.models, topicRepository.model, quotaRepository.model],
    repositories: { debates, topics: topicRepository },
    services: {
      topics,
      quotas,
      debates: createDebateService({ db, debates, lifecycle, topics, quotas, idempotency, limits }),
      history: createHistory({ debates, limits: limits.api }),
      sweepDebates: createSweeper({ debates, lifecycle, rules: limits.lifecycle, logger }),
    },
  };
}
