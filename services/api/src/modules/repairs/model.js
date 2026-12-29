import { Schema } from 'mongoose';

export const REPAIR_STATES = ['uploading', 'listening', 'judging', 'done', 'failed'];
const level = { type: Number, default: null, min: 0, max: 5 };

/** PRD 40.3. One more try at one argument. The report it belongs to never changes (REPAIR-03). */
const schema = new Schema(
  {
    _id: { type: String, required: true },
    user_id: { type: Schema.Types.ObjectId, required: true },
    debate_id: { type: String, required: true },
    evaluation_id: { type: String, required: true },
    argument_unit_id: { type: String, required: true },
    criterion: { type: String, required: true },
    /** 1, 2 or 3 (REPAIR-04). */
    attempt: { type: Number, required: true, min: 1 },
    input_type: { type: String, enum: ['voice', 'text'], required: true },
    state: { type: String, enum: REPAIR_STATES, required: true },
    text: { type: String, default: null, maxlength: 6000 },
    recording_id: { type: String, default: null },
    level_before: level,
    level_after: level,
    comment: { type: String, default: null, maxlength: 400 },
    evaluator_version: { type: String, default: null },
    error_code: { type: String, default: null },
    /** The same words can be sent again after a failure. */
    retryable: { type: Boolean, default: false },
    /** Set when nothing was judged on purpose. */
    reason: { type: String, enum: ['safety_stop', null], default: null },
    /** How often a job was started, so another try is another job. */
    run: { type: Number, default: 1, min: 1 },
    quota_day: { type: String, required: true },
    /** A11Y-08, as it was when this try began. */
    time_factor: { type: Number, enum: [1, 1.5], default: 1 },
    practice_day: { type: String, default: null },
    practiced_at: { type: Date, default: null },
  },
  {
    collection: 'repairs',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ evaluation_id: 1, argument_unit_id: 1, attempt: 1 }, { unique: true, name: 'attempts' });
schema.index({ user_id: 1, state: 1 }, { name: 'by_user' });
schema.index({ debate_id: 1 }, { name: 'by_debate' });
schema.index({ state: 1, updated_at: 1 }, { name: 'stuck' });

/** @param {import('mongoose').Connection} connection */
export const repairModel = (connection) => connection.model('Repair', schema);
