import { Schema } from 'mongoose';
import { MODES } from '../debates/model.js';

export const SKILLS = [
  'logic',
  'critical_thinking',
  'clarity',
  'evidence',
  'counterargument',
  'coherence',
  'relevance',
];
export const STAGES = ['reading', 'checking_evidence', 'scoring', 'writing_feedback'];
const options = (collection) => ({
  collection,
  versionKey: false,
  strict: 'throw',
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
});
const nested = (fields) => new Schema(fields, { _id: false, strict: 'throw' });

/** PRD 40.3. `result` is the document from the evaluator: levels, quotes, weights and version (SCORE-06). */
const evaluation = new Schema(
  {
    _id: { type: String, required: true },
    schema_version: { type: Number, default: 1 },
    debate_id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, required: true },
    mode: { type: String, enum: MODES, required: true },
    status: { type: String, enum: ['running', 'ready', 'not_scored', 'failed'], default: 'running' },
    stage: { type: String, enum: [...STAGES, null], default: 'reading' },
    attempt: { type: Number, default: 1, min: 1 },
    evaluator_version: { type: String, required: true },
    input_hash: { type: String, required: true },
    transcript_checked: { type: Boolean, required: true },
    turns: { type: [nested({ label: String, turn_id: String, round: { type: Number, default: null } })], default: [] },
    result: { type: Object, default: null },
    failure: { type: String, default: null },
    automatic_retries: { type: Number, default: 0, min: 0 },
    manual_retries: { type: [Date], default: [] },
    next_retry_at: { type: Date, default: null },
    feedback: {
      type: nested({ fair: Boolean, reason: { type: String, default: null }, shared: Boolean, at: Date }),
      default: null,
    },
    /** How the person treated their own earlier arguments, when this debate took the other side (PRD 23.3). */
    fairness: {
      type: nested({
        status: { type: String, enum: ['running', 'ready', 'unavailable'], required: true },
        debate_id: { type: String, required: true },
        points: { type: [Object], default: [] },
      }),
      default: null,
    },
    needs_review: { type: Boolean, default: false },
    /** EVALS-03: set at finish time if the debate language was in scoring.beta_languages. */
    beta_language: { type: Boolean, default: false },
    /** The first time its owner saw the report. */
    opened_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
  },
  options('debate_evaluations'),
);
evaluation.index({ debate_id: 1, evaluator_version: 1, input_hash: 1 }, { unique: true, name: 'same_input' });
evaluation.index({ user_id: 1, created_at: -1 }, { name: 'by_user' });
evaluation.index({ status: 1, next_retry_at: 1 }, { name: 'retry' });
evaluation.index({ needs_review: 1 }, { partialFilterExpression: { needs_review: true }, name: 'review' });

const skill = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    debate_id: { type: String, required: true },
    evaluation_id: { type: String, required: true },
    skill: { type: String, enum: SKILLS, required: true },
    score: { type: Number, required: true, min: 0, max: 96 },
    mode: { type: String, enum: MODES, required: true },
    eligible: { type: Boolean, required: true },
    evaluator_version: { type: String, required: true },
    scored_at: { type: Date, required: true },
  },
  options('skill_scores'),
);
skill.index({ user_id: 1, skill: 1, scored_at: -1 }, { name: 'newest' });
skill.index({ evaluation_id: 1, skill: 1 }, { unique: true, name: 'once' });
skill.index({ debate_id: 1 }, { name: 'by_debate' });

const version = new Schema(
  {
    _id: { type: String, required: true },
    rubric_version: { type: Number, required: true },
    rubric_hash: { type: String, required: true },
    provider: { type: String, required: true },
    model: { type: String, required: true },
    noise_band: { type: Number, required: true, min: 0 },
    /** Null until the calibration set was scored five times with this version (TRUST-01). */
    calibration_report: { type: Object, default: null },
    status: { type: String, enum: ['draft', 'active', 'retired'], default: 'draft' },
    activated_at: { type: Date, default: null },
  },
  options('evaluator_versions'),
);

/** @param {import('mongoose').Connection} connection */
export const evaluationModels = (connection) => ({
  Evaluation: connection.model('DebateEvaluation', evaluation),
  Skill: connection.model('SkillScore', skill),
  Version: connection.model('EvaluatorVersion', version),
});
