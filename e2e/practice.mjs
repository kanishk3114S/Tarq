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

const SAID = [
  'Um, schools should start later in the morning because teenagers, you know, fall asleep later than adults do.',
  'At the end of the day a later start costs very little, and, like, every student gets one more hour of sleep.',
  'Some people say that parents go to work early, but uh older students can travel alone.',
  'At the end of the day a tired class learns nothing, so basically everybody loses that first hour.',
];
/** Speech with the time of each word, which no stand-in gives. A little faster in each debate. @param {import('mongoose').Connection} db @param {any} userId */
export async function addSpeech(db, userId) {
  const debates = await db
    .collection('debates')
    .find({ user_id: userId, status: 'completed' })
    .sort({ ended_at: 1 })
    .toArray();
  const turn = await db.collection('debate_turns').findOne({ user_id: userId, participant: 'user' });
  for (const [index, debate] of debates.entries()) {
    const id = newResourceId('trn');
    const step = 480 - index * 12;
    const words = [];
    let at = 400;
    const segments = SAID.map((text, line) => {
      const start = at;
      for (const word of text.split(' ')) {
        words.push({ text: word, start_ms: at, end_ms: at + step });
        at += step;
      }
      const end = at;
      at += line === 1 ? 2600 + index * 100 : 300;
      return { id: `s${line + 1}`, start_ms: start, end_ms: end, text, confidence: 0.95 };
    });
    const owner = { debate_id: debate._id, user_id: userId };
    const now = debate.ended_at;
    await db
      .collection('debate_turns')
      .insertOne({ ...turn, _id: id, ...owner, sequence_number: 900, input_type: 'voice', content: SAID.join(' ') });
    await db.collection('transcripts').insertOne({
      ...{ _id: newResourceId('trs'), schema_version: 1, turn_id: id, ...owner, created_at: now, updated_at: now },
      ...{ original_text: SAID.join(' '), original_segments: segments, words, corrected_text: null },
      ...{ corrected_segments: null, change_ratio: 0, confidence: 0.95, detected_language: 'en', duration_ms: at },
      ...{ provider: 'fake', model: 'fake-stt-1', mode: 'fixed', is_verbatim: true, checksum: null },
    });
  }
}
