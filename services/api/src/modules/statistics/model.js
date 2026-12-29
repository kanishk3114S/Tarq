import { Schema } from 'mongoose';
import { MODES } from '../debates/model.js';

const part = (fields) => new Schema(fields, { _id: false, strict: 'throw' });
const mode = part({
  scored: { type: Number, default: 0 },
  latest: { type: Number, default: null },
  best: { type: Number, default: null },
});

/** PRD 40.4: a cache. Everything in it can be worked out again (ANA-03), and `compute.js` is the only place that knows how. */
const schema = new Schema(
  {
    user_id: { type: Schema.Types.ObjectId, required: true },
    scored_debates: { type: Number, required: true, min: 0 },
    modes: {
      type: part(Object.fromEntries(MODES.map((name) => [name, { type: mode, required: true }]))),
      required: true,
    },
    speaking_ms: { type: Number, required: true, min: 0 },
    repairs_landed: { type: Number, required: true, min: 0 },
    /** Days that were earned, in order. Streak and freezes follow from them and from what day it is. */
    days: { type: [String], default: [] },
  },
  {
    collection: 'user_statistics',
    versionKey: false,
    strict: 'throw',
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  },
);
schema.index({ user_id: 1 }, { unique: true, name: 'user' });

/** @param {import('mongoose').Connection} connection */
export const statisticsModel = (connection) => connection.model('UserStatistics', schema);
