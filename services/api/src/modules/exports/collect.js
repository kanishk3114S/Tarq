/**
 * What belongs to a person, field by field. A new field stays out until somebody writes it here, so a secret cannot
 * slip into a download. `deletion covers every collection` in the tests makes sure no collection is forgotten.
 */
const PARTS = {
  consents: ['consents', 'purpose granted document_version source created_at'],
  sessions: ['refresh_sessions', 'device country ip_prefix created_at last_used_at expires_at revoked_at'],
  debates: [
    'debates',
    'mode status topic user_position difficulty language input_mode config keep_audio time_factor attempt_group_id attempt_number daily_date practice_day switched_from rounds_completed user_speaking_ms live_state started_at ended_at completed_at end_reason score_summary created_at',
  ],
  turns: [
    'debate_turns',
    'debate_id sequence_number round participant input_type content reply_to_turn_id quote mentions move is_closing state created_at',
  ],
  transcripts: [
    'transcripts',
    'debate_id turn_id original_text original_segments words corrected_text corrected_segments change_ratio confidence detected_language duration_ms provider model created_at',
  ],
  reports: [
    'debate_evaluations',
    'debate_id mode status evaluator_version transcript_checked turns result feedback fairness opened_at completed_at created_at',
  ],
  repairs: [
    'repairs',
    'debate_id evaluation_id argument_unit_id criterion attempt input_type state text level_before level_after comment evaluator_version practice_day created_at',
  ],
  skill_scores: ['skill_scores', 'debate_id skill score mode eligible evaluator_version scored_at'],
  statistics: ['user_statistics', 'scored_debates modes speaking_ms repairs_landed days updated_at'],
  achievements: ['achievements', 'achievement_code unlocked_at context'],
  notifications: ['notifications', 'type debate_id title count in_app read_at created_at'],
  daily_use: ['quota_counters', 'day counts'],
  data_requests: ['data_requests', 'type status created_at finished_at'],
};
const PROFILE =
  'email email_verified_at name display_name username username_changed_at bio country timezone debate_language experience_level goals role settings onboarding adult_confirmed_at created_at';
const RECORDINGS = 'debate_id turn_id kind mime_type size duration_ms delete_after created_at';
const NAMED_IDS = new Set(['debates', 'turns', 'transcripts', 'reports', 'repairs']);

/** The collections an export reads, for the test that compares it with the deletion. */
export const COLLECTIONS = ['users', 'recordings', ...Object.values(PARTS).map(([collection]) => collection)];

const pick = (row, fields) =>
  Object.fromEntries(
    fields
      .split(' ')
      .filter((field) => row[field] !== undefined)
      .map((field) => [field, row[field]]),
  );

/**
 * Everything one person has here, as plain data.
 * @param {import('mongoose').Connection} db @param {import('mongoose').Types.ObjectId} userId
 * @returns {Promise<{data: any, sounds: {id: string, object_key: string, mime_type: string, size: number}[]} | null>}
 */
export async function collect(db, userId) {
  const user = await db.collection('users').findOne({ _id: userId });
  if (!user) return null;
  const parts = {};
  for (const [name, [collection, fields]] of Object.entries(PARTS)) {
    const rows = await db.collection(collection).find({ user_id: userId }).sort({ _id: 1 }).toArray();
    parts[name] = rows.map((row) => ({ ...(NAMED_IDS.has(name) && { id: row._id }), ...pick(row, fields) }));
  }
  const recordings = await db
    .collection('recordings')
    .find({ user_id: userId, status: 'ready', keep: true })
    .sort({ created_at: 1 })
    .toArray();
  return {
    data: {
      profile: pick(user, PROFILE),
      ...parts,
      recordings: recordings.map((row) => ({ id: row._id, ...pick(row, RECORDINGS) })),
    },
    sounds: recordings.map(({ _id: id, object_key, mime_type, size }) => ({ id, object_key, mime_type, size })),
  };
}
