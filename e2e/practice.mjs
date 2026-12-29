/**
 * Weeks of practice cannot be waited for either. The newest scored debate of somebody is copied into the days before,
 * with other topics and scores, and the numbers are then worked out by the same code that production uses.
 */
import { createDebateRepository } from '../services/api/src/modules/debates/repository.js';
import { createEvaluationRepository } from '../services/api/src/modules/evaluations/repository.js';
import { createRepairRepository } from '../services/api/src/modules/repairs/repository.js';
import { createStatistics } from '../services/api/src/modules/statistics/service.js';
import { levelName, levelScore } from '../services/api/src/modules/evaluations/arithmetic.js';
import { newResourceId } from '../services/api/src/platform/ids.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const LEVELS = [1, 2, 2, 3, 2, 3, 4, 3];
const logger = { info() {}, warn() {}, error() {}, debug() {} };

/** @param {import('mongoose').Connection} db @param {any} userId @param {any} newest */
export async function addPractice(db, userId, newest) {
  const debates = db.collection('debates');
  const evaluations = db.collection('debate_evaluations');
  const report = await evaluations.findOne({ debate_id: newest._id, status: 'ready' });
  const topics = await db.collection('topics').find({ status: 'active' }).limit(LEVELS.length).toArray();
  for (const [index, level] of LEVELS.entries()) {
    const at = new Date(Date.now() - (LEVELS.length - index) * DAY_MS);
    const id = newResourceId('dbt');
    const evaluationId = newResourceId('evl');
    const { titles, category, sensitivity, _id: topicId } = topics[index % topics.length];
    // The last two are tries at the same thing.
    const again = index >= LEVELS.length - 2;
    const topic = {
      ...newest.topic,
      topic_id: topicId,
      title: titles.en,
      proposition: titles.en,
      category,
      sensitivity,
    };
    const score = (key) => levelScore(Math.min(5, level + (key.length % 3 === 0 ? 1 : 0)), 'mid');
    const criteria = report.result.criteria.map((item) => ({ ...item, score: score(item.key) }));
    const overall = Math.round(criteria.reduce((sum, { score: value, weight }) => sum + (value * weight) / 100, 0));
    const [weak] = report.result.report.weakest;
    const weakest = weak ? [weak] : [];
    const result = {
      ...report.result,
      criteria,
      overall,
      level_name: levelName(overall),
      labels: [],
      counts_in_trends: true,
      report: { ...report.result.report, weakest },
    };
    await debates.insertOne({
      ...newest,
      _id: id,
      topic: again ? { ...newest.topic } : topic,
      attempt_group_id: again ? 'again' + newest._id : id,
      attempt_number: again ? index - LEVELS.length + 3 : 1,
      user_position: index % 3 === 1 && !again ? 'against' : 'for',
      evaluation_id: evaluationId,
      daily_date: null,
      practice_day: at.toISOString().slice(0, 10),
      ...Object.fromEntries(
        ['created_at', 'started_at', 'ended_at', 'completed_at', 'practiced_at', 'last_activity_at'].map((key) => [
          key,
          at,
        ]),
      ),
    });
    const times = { created_at: at, completed_at: at, opened_at: at };
    await evaluations.insertOne({ ...report, _id: evaluationId, debate_id: id, result, ...times });
  }
  const statistics = createStatistics({
    db,
    debates: createDebateRepository(db),
    evaluations: createEvaluationRepository(db),
    repairs: createRepairRepository(db),
    logger,
  });
  await statistics.rebuild(userId);
}
