import { Schema } from 'mongoose';
import { CATEGORIES } from '../topics/model.js';
import { DIFFICULTIES, LANGUAGES } from '../users/model.js';
import { STATES } from './states.js';

export const MODES = ['solo', 'duo', 'group'];
export const END_REASONS = [
  'user_ended',
  'nothing_said',
  'not_evaluated',
  'user_cancelled',
  'inactive',
  'draft_expired',
  'too_short',
  'too_few_turns',
  'unsupported_language',
  'check_transcript',
  'safety_stop',
];
const MAX_LIVE_STATE_BYTES = 32 * 1024;
const nested = (fields) => new Schema(fields, { _id: false, strict: 'throw' });
const options = (collection, timestamps) => ({ collection, versionKey: false, strict: 'throw', timestamps });
const count = { type: Number, default: 0, min: 0 };

/** Copied in when the debate is made. A later edit of the topic changes nothing here (SETUP-04). */
const topic = nested({
  topic_id: { type: String, default: null },
  title: { type: String, required: true, maxlength: 200 },
  proposition: { type: String, required: true, maxlength: 200 },
  category: { type: String, enum: CATEGORIES, required: true },
  sensitivity: { type: String, enum: ['standard', 'careful'], required: true },
  is_custom: { type: Boolean, required: true },
  evidence_pack: { type: [Object], default: [] },
});

/** PRD 40.2. */
const debate = new Schema(
  {
    _id: { type: String, required: true },
    schema_version: { type: Number, default: 1 },
    user_id: { type: Schema.Types.ObjectId, required: true },
    mode: { type: String, enum: MODES, required: true },
    status: { type: String, enum: STATES, default: 'draft' },
    version: { type: Number, default: 1 },
    topic: { type: topic, required: true },
    user_position: { type: String, enum: ['for', 'against', 'explore'], required: true },
    difficulty: { type: String, enum: DIFFICULTIES, required: true },
    language: { type: String, enum: LANGUAGES, required: true },
    input_mode: { type: String, enum: ['voice', 'text'], required: true },
    config: { type: Object, required: true },
    keep_audio: { type: Boolean, required: true },
    attempt_group_id: { type: String, required: true },
    attempt_number: { type: Number, default: 1, min: 1 },
    /** A11Y-08: 1.5 when "More time" was on at the start. Fixed from then on, like every rule of the debate. */
    time_factor: { type: Number, enum: [1, 1.5], default: 1 },
    /** The daily challenge this was for. */
    daily_date: { type: String, default: null },
    /** STREAK-01: when the person stopped speaking or typing, and which day that was where they are. */
    practice_day: { type: String, default: null },
    practiced_at: { type: Date, default: null },
    /** The debate whose other side this one argues (PRD 23.3). */
    switched_from: { type: String, default: null },
    quota_day: { type: String, default: null },
    next_sequence: { type: Number, default: 1, min: 1 },
    rounds_completed: count,
    user_speaking_ms: count,
    live_state: {
      type: Object,
      default: null,
      validate: (value) => value === null || Buffer.byteLength(JSON.stringify(value)) <= MAX_LIVE_STATE_BYTES,
    },
    started_at: { type: Date, default: null },
    ended_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
    last_activity_at: { type: Date, required: true },
    end_reason: { type: String, enum: [...END_REASONS, null], default: null },
    evaluation_id: { type: String, default: null },
    /** At least 40 words were said, so a report is possible (PRD 12.1). */
    enough_words: { type: Boolean, default: false },
    /** Copied from the evaluation, so the progress page asks one collection. */
    evaluator_version: { type: String, default: null },
    counts_in_trends: { type: Boolean, default: false },
    score_summary: { type: nested({ total: Number, label: String }), default: null },
    /** Hidden from now on and removed a few seconds later (HIST-04). */
    deleted_at: { type: Date, default: null },
  },
  options('debates', { createdAt: 'created_at', updatedAt: 'updated_at' }),
);
debate.index({ user_id: 1, created_at: -1 }, { name: 'newest' });
debate.index({ user_id: 1, mode: 1, created_at: -1 }, { name: 'newest_by_mode' });
debate.index({ user_id: 1, status: 1 }, { name: 'by_status' });
debate.index({ status: 1, last_activity_at: 1 }, { name: 'idle' });
debate.index({ completed_at: 1 }, { partialFilterExpression: { completed_at: { $type: 'date' } }, name: 'finished' });
debate.index({ user_id: 1, attempt_group_id: 1 }, { name: 'attempts' });
debate.index(
  { user_id: 1, daily_date: 1 },
  { partialFilterExpression: { daily_date: { $type: 'string' } }, name: 'daily' },
);
// LIFE-03, so two requests at the same moment cannot both start one.
debate.index({ user_id: 1 }, { unique: true, partialFilterExpression: { status: 'active' }, name: 'one_active' });
debate.index({ deleted_at: 1 }, { partialFilterExpression: { deleted_at: { $type: 'date' } }, name: 'deleted' });

const turn = new Schema(
  {
    _id: { type: String, required: true },
    schema_version: { type: Number, default: 1 },
    debate_id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, required: true },
    sequence_number: { type: Number, required: true, min: 1 },
    round: { type: Number, default: null },
    participant: { type: String, enum: ['user', 'opponent', 'agent_a', 'agent_b', 'moderator'], required: true },
    input_type: { type: String, enum: ['voice', 'text', 'generated'], required: true },
    content: { type: String, default: '', maxlength: 20_000 },
    transcript_id: { type: String, default: null },
    reply_to_turn_id: { type: String, default: null },
    /** The words of that turn which are quoted, copied and checked by the server. */
    quote: { type: String, default: null, maxlength: 300 },
    mentions: { type: [String], default: [] },
    /** GROUP: its number in the discussion. A message that was skipped uses one up too. */
    message_number: { type: Number, default: null },
    move: { type: String, default: null },
    obligation_ids: { type: [String], default: [] },
    /** PRD 8.2. `recording` and `playing_audio` exist only in the browser. */
    state: {
      type: String,
      enum: [
        'waiting_for_user',
        'uploading',
        'transcribing',
        'analyzing',
        'generating_response',
        'generating_audio',
        'ready',
        'completed',
        'failed',
        'cancelled',
      ],
      required: true,
    },
    error_code: { type: String, default: null },
    retryable: { type: Boolean, default: false },
    /** How often a stage was started. Part of every job id, so a retry is a new job. */
    attempt: { type: Number, default: 1, min: 1 },
    is_closing: { type: Boolean, default: false },
    /** Spoken sentences that wait in the playback buffer (FLOW-02). */
    audio: {
      type: [nested({ index: Number, mime: String, duration_ms: Number })],
      default: [],
    },
    audio_until: { type: Date, default: null },
    failed_stage: { type: String, enum: ['upload', 'stt', 'llm', 'tts', null], default: null },
    is_open: { type: Boolean, required: true },
    idempotency_key: { type: String },
    idempotency_body_hash: { type: String },
    audio_status: { type: String, enum: ['none', 'pending', 'ready', 'unavailable'], default: 'none' },
    recording_id: { type: String, default: null },
    stage_timings: { type: Object, default: null },
    safety_flags: { type: [String], default: [] },
  },
  options('debate_turns', { createdAt: 'created_at', updatedAt: 'updated_at' }),
);
turn.index({ debate_id: 1, sequence_number: 1 }, { unique: true, name: 'sequence' });
turn.index(
  { debate_id: 1 },
  { unique: true, partialFilterExpression: { is_open: true, participant: 'user' }, name: 'one_open_turn' },
);
// "Sparse" on two fields would still index turns without a key, because debate_id is always there.
turn.index(
  { debate_id: 1, idempotency_key: 1 },
  { unique: true, partialFilterExpression: { idempotency_key: { $type: 'string' } }, name: 'idempotency' },
);
turn.index({ user_id: 1 }, { name: 'by_user' });
turn.index({ state: 1, updated_at: 1 }, { name: 'stuck' });

const EVENT_DAYS = 180;
const event = new Schema(
  {
    debate_id: { type: String, required: true },
    type: { type: String, enum: ['created', 'transition'], required: true },
    from: { type: String, enum: [...STATES, null], default: null },
    to: { type: String, enum: STATES, required: true },
    actor: { type: String, enum: ['user', 'system'], required: true },
    reason: { type: String, required: true, maxlength: 60 },
    request_id: { type: String, required: true },
  },
  options('debate_events', { createdAt: 'created_at', updatedAt: false }),
);
event.index({ debate_id: 1, created_at: 1 }, { name: 'by_debate' });
event.index({ created_at: 1 }, { expireAfterSeconds: EVENT_DAYS * 24 * 60 * 60, name: 'retention' });

/** @param {import('mongoose').Connection} connection */
export const debateModels = (connection) => ({
  Debate: connection.model('Debate', debate),
  Turn: connection.model('DebateTurn', turn),
  Event: connection.model('DebateEvent', event),
});
