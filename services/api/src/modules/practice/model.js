import { Schema } from 'mongoose';
import { CODES } from './achievements.js';

const options = (collection) => ({
  collection,
  versionKey: false,
  strict: 'throw',
  timestamps: { createdAt: 'created_at', updatedAt: false },
});

/** One topic per calendar day, the same for everybody whose day it is (PRD 24.1). */
const daily = new Schema(
  {
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    topic_id: { type: String, required: true },
    source: { type: String, enum: ['editor', 'automatic'], required: true },
  },
  options('daily_challenges'),
);
daily.index({ date: 1 }, { unique: true, name: 'date' });
daily.index({ topic_id: 1, date: -1 }, { name: 'by_topic' });

const achievement = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    achievement_code: { type: String, enum: CODES, required: true },
    unlocked_at: { type: Date, required: true },
    /** What it was for, as an id and never as words. */
    context: {
      type: new Schema({ debate_id: { type: String, default: null } }, { _id: false, strict: 'throw' }),
      default: null,
    },
  },
  options('achievements'),
);
achievement.index({ user_id: 1, achievement_code: 1 }, { unique: true, name: 'once' });

/** @param {import('mongoose').Connection} connection */
export const practiceModels = (connection) => ({
  Daily: connection.model('DailyChallenge', daily),
  Achievement: connection.model('Achievement', achievement),
});
