import { Schema } from 'mongoose';

const choice = (values, initial) => ({ type: String, enum: values, default: initial });
const flag = (initial) => ({ type: Boolean, default: initial });
const part = (fields) => ({ type: new Schema(fields, { _id: false, strict: 'throw' }), default: () => ({}) });

export const LANGUAGES = ['en', 'hi', 'hi-Latn'];
export const ROLES = ['user', 'content_editor', 'admin'];
export const DIFFICULTIES = ['beginner', 'intermediate', 'advanced'];

/** PRD 19.3. Recording and every optional use of data start switched off (PRD 53.2). */
const settings = part({
  debate: part({
    difficulty: choice(DIFFICULTIES, 'intermediate'),
    personality: choice(['friendly', 'challenging', 'aggressive', 'socratic'], 'challenging'),
    voice: { type: String, default: null },
    speed: { type: Number, default: 1, min: 0.5, max: 2 },
  }),
  audio: part({ volume: { type: Number, default: 1, min: 0, max: 1 }, autoplay: flag(true) }),
  privacy: part({
    keep_audio: flag(false),
    audio_retention: choice(['7', '30', '90', 'forever'], '30'),
    improvement: flag(false),
  }),
  notifications: part({
    report_ready: flag(false),
    streak_reminder: flag(false),
    weekly_progress: flag(false),
    product_news: flag(false),
    report_ready_app: flag(true),
    streak_reminder_app: flag(false),
    weekly_progress_app: flag(true),
  }),
  accessibility: part({
    motion: choice(['system', 'reduce', 'allow'], 'system'),
    larger_text: flag(false),
    captions: flag(true),
    talk: choice(['hold', 'tap'], 'hold'),
    more_time: flag(false),
  }),
});

const schema = new Schema(
  {
    schema_version: { type: Number, default: 1 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    password_hash: { type: String, default: null, select: false },
    email_verified_at: { type: Date, required: true },
    name: { type: String, required: true, maxlength: 60 },
    display_name: { type: String, required: true, maxlength: 60 },
    username: { type: String, required: true, lowercase: true, match: /^[a-z0-9_]{3,20}$/ },
    username_changed_at: { type: Date, default: null },
    avatar_key: { type: String, default: null },
    bio: { type: String, default: '', maxlength: 160 },
    country: { type: String, default: null },
    timezone: { type: String, default: 'UTC' },
    /** STREAK-03: the zone that decides whose day it is. It follows `timezone` at most once a week. */
    practice_zone: {
      type: new Schema({ name: String, since: Date }, { _id: false, strict: 'throw' }),
      default: null,
    },
    debate_language: choice(LANGUAGES, 'en'),
    experience_level: { type: String, enum: ['new', 'some', 'experienced', null], default: null },
    goals: {
      type: [{ type: String, enum: ['reasoning', 'communication', 'interviews', 'group_discussions', 'general'] }],
      default: [],
    },
    role: choice(ROLES, 'user'),
    status: choice(['active', 'suspended', 'deleting'], 'active'),
    settings,
    onboarding: part({
      status: choice(['pending', 'in_progress', 'completed', 'skipped'], 'pending'),
      step: { type: Number, default: 0, min: 0, max: 4 },
    }),
    adult_confirmed_at: { type: Date, required: true },
  },
  {
    collection: 'users',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ email: 1 }, { unique: true, name: 'email' });
schema.index({ username: 1 }, { unique: true, name: 'username' });

/** @param {import('mongoose').Connection} connection */
export const userModel = (connection) => connection.model('User', schema);
