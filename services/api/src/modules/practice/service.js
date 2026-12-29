import mongoose from 'mongoose';
import { sha256 } from '../../platform/crypto.js';
import { inTransaction } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { addDays, localDay } from '../../platform/local-time.js';
import { presentAdminTopic, presentTopic } from '../topics/present.js';
import { CODES, newlyEarned } from './achievements.js';
import { practiceModels } from './model.js';
import { practiceZone, streakOf } from './streak.js';

const { trusted } = mongoose;
/** Five weeks, so the page can draw whole weeks. */
const SHOWN_DAYS = 35;
const invalid = (field, issue, message) => new AppError('VALIDATION_ERROR', message, { details: [{ field, issue }] });

/**
 * Daily challenge, streak and achievements (PRD 24). Rules on the server only, and nothing here is a competition.
 * @param {{db: any, topics: any, users: any, debates: any, evaluations: any, statistics: any, audit: any, limits: any}} dependencies
 */
export function createPractice({ db, topics, users, debates, evaluations, statistics, audit, limits }) {
  const { Daily, Achievement } = practiceModels(db);
  const daysAhead = limits.daily.days_ahead;
  const band = limits.scoring.noise_band_min_points;

  /** Nobody scheduled anything: a topic that was never the one, in an order that everybody works out alike. */
  async function pick(date) {
    const active = await topics.activeIds();
    if (!active.length) return null;
    const used = await Daily.find({}).sort({ date: 1 }).select('topic_id date').lean();
    const lastUsed = new Map(used.map((row) => [row.topic_id, row.date]));
    const fresh = active.filter((id) => !lastUsed.has(id));
    // All of them had their day. Then the one whose day is longest ago.
    if (!fresh.length) return active.toSorted((a, b) => lastUsed.get(a).localeCompare(lastUsed.get(b)))[0];
    return fresh.toSorted((a, b) => sha256(`${date}:${a}`).localeCompare(sha256(`${date}:${b}`)))[0];
  }

  /** @param {string} date */
  async function topicOf(date) {
    const planned = await Daily.findOne({ date }).lean();
    const topic = planned && (await topics.findActive(planned.topic_id));
    if (topic) return topic;
    const id = await pick(date);
    if (!id) return null;
    // The first visitor of a day writes it down. Two at once agree, because the date is unique.
    const was = planned ? { topic_id: planned.topic_id } : {};
    await Daily.updateOne(
      { date, ...was },
      { $set: { topic_id: id, source: 'automatic' } },
      { upsert: !planned, runValidators: true },
    ).catch((error) => {
      if (error?.code !== 11000) throw error;
    });
    const row = await Daily.findOne({ date }).lean();
    return row && topics.find(row.topic_id);
  }

  const zoneOf = (user) => practiceZone(user, new Date()).name;
  const streakFor = async (user, today) => streakOf((await statistics.of(user._id))?.days ?? [], today);

  return {
    models: [Daily, Achievement],
    /** The day it is for this person, as streaks count it. @param {any} user */
    todayOf: (user) => localDay(new Date(), zoneOf(user)),
    streakFor,

    /**
     * STREAK-01: which day somebody practised on is decided by when they stopped speaking or typing.
     * @param {any} user @param {Date} at @param {import('mongoose').ClientSession} session
     */
    async stamp(user, at, session) {
      const { changed, ...zone } = practiceZone(user, new Date());
      if (changed) await users.update(user._id, { practice_zone: zone }, session);
      return { practice_day: localDay(at, zone.name), practiced_at: at };
    },
    /** The challenge this debate was for. Starting before midnight and finishing after it still counts. @param {any} user @param {any} debate @param {string} day */
    async challengeOf(user, debate, day) {
      const { topic_id: topicId } = debate.topic;
      if (!topicId) return null;
      const started = localDay(debate.started_at ?? new Date(), zoneOf(user));
      const row = await Daily.findOne({ topic_id: topicId, date: trusted({ $in: [day, started] }) }).lean();
      return row?.date ?? null;
    },

    /** @param {any} user */
    async today(user) {
      const date = localDay(new Date(), zoneOf(user));
      const [topic, done, saved] = await Promise.all([
        topicOf(date),
        debates.dailyDone(user._id, date),
        statistics.of(user._id),
      ]);
      const days = saved?.days ?? [];
      const since = addDays(date, 1 - SHOWN_DAYS);
      return {
        date,
        topic: topic && presentTopic(topic),
        debate_id: done?._id ?? null,
        streak: streakOf(days, date),
        days: days.filter((day) => day >= since && day <= date),
      };
    },
    /** @param {any} userId */
    async achievements(userId) {
      const rows = new Map(
        (await Achievement.find({ user_id: userId }).lean()).map((row) => [row.achievement_code, row.unlocked_at]),
      );
      return {
        achievements: CODES.map((code) => ({ code, unlocked_at: rows.get(code)?.toISOString() ?? null })),
      };
    },
    /**
     * In the transaction of the evaluation or repair that may have earned something. Asking twice changes nothing.
     * @param {any} userId @param {{debates: any[], statistics: any}} facts From `statistics.refresh`.
     * @param {string | null} debateId @param {import('mongoose').ClientSession} session
     */
    async award(userId, facts, debateId, session) {
      const known = await Achievement.distinct('achievement_code', { user_id: userId }).session(session);
      const { best: bestStreak } = streakOf(facts.statistics.days, facts.statistics.days.at(-1) ?? '1970-01-01');
      const codes = newlyEarned(
        {
          debates: facts.debates,
          evaluations: await evaluations.readyFor(userId, session),
          landed: facts.statistics.repairs_landed,
          bestStreak,
          rules: limits.scoring,
          band,
        },
        known,
      );
      const unlockedAt = new Date();
      for (const code of codes) {
        await Achievement.updateOne(
          { user_id: userId, achievement_code: code },
          { $setOnInsert: { unlocked_at: unlockedAt, context: { debate_id: debateId } } },
          { upsert: true, session, runValidators: true },
        );
      }
      return codes;
    },

    /** For editors: the days to come, with the gaps. The first one is tomorrow everywhere, so nobody's day changes under them. */
    async plan() {
      const first = addDays(localDay(new Date(), 'Pacific/Kiritimati'), 1);
      const dates = Array.from({ length: daysAhead }, (_, index) => addDays(first, index));
      const rows = await Daily.find({ date: trusted({ $in: dates }) }).lean();
      const days = await Promise.all(
        dates.map(async (date) => {
          const row = rows.find((item) => item.date === date);
          const topic = row && (await topics.find(row.topic_id));
          return { date, topic: topic ? presentAdminTopic(topic) : null };
        }),
      );
      return { days };
    },
    /** @param {any} actor @param {string} date @param {string | null} topicId Null leaves the day to TARQ. @param {string} requestId */
    async schedule(actor, date, topicId, requestId) {
      const { days } = await this.plan();
      const day = days.find((item) => item.date === date);
      if (!day) throw invalid('date', 'range', `Pick one of the next ${daysAhead} days.`);
      if (topicId && !(await topics.findActive(topicId))) {
        throw invalid('topic_id', 'not_active', 'Only a published topic can be scheduled.');
      }
      await inTransaction(db, async (session) => {
        if (topicId) {
          const change = { $set: { topic_id: topicId, source: 'editor' } };
          await Daily.updateOne({ date }, change, { upsert: true, session, runValidators: true });
        } else {
          await Daily.deleteOne({ date }, { session });
        }
        const entry = {
          actor_id: actor._id,
          action: 'daily.schedule',
          target_type: 'daily_challenge',
          target_id: date,
          before: { topic_id: day.topic?.id ?? null },
          after: { topic_id: topicId },
          request_id: requestId,
        };
        await audit.add(entry, session);
      });
      return this.plan();
    },
    /** @param {any} userId */
    erase: (userId) => Achievement.deleteMany({ user_id: userId }),
  };
}
