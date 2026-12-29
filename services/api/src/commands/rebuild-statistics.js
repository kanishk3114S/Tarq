/** ANA-03: work every number out again from the evaluations. Usage: npm run rebuild:statistics [-- user-id] */
import { Types } from 'mongoose';
import { createDebateRepository } from '../modules/debates/repository.js';
import { createEvaluationRepository } from '../modules/evaluations/repository.js';
import { createRepairRepository } from '../modules/repairs/repository.js';
import { createStatistics } from '../modules/statistics/service.js';
import { loadConfig } from '../platform/config.js';
import { connectDatabase } from '../platform/db.js';
import { createLogger } from '../platform/logger.js';

const [only] = process.argv.slice(2);
const db = await connectDatabase(loadConfig(process.env).mongodbUri);
try {
  const evaluations = createEvaluationRepository(db);
  const statistics = createStatistics({
    db,
    debates: createDebateRepository(db),
    evaluations,
    repairs: createRepairRepository(db),
    logger: createLogger({ service: 'rebuild', level: 'info' }),
  });
  await statistics.model.createCollection();
  await statistics.model.createIndexes();
  const people = only ? [new Types.ObjectId(only)] : await evaluations.people();
  let changed = 0;
  for (const userId of people) {
    if ((await statistics.problems(userId)).length) changed += 1;
    await statistics.rebuild(userId);
  }
  process.stdout.write(`Rebuilt ${people.length}. ${changed} of them had numbers that did not add up.\n`);
} finally {
  await db.close();
}
