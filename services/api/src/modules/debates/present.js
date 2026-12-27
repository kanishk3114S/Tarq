const iso = (date) => date?.toISOString() ?? null;

/** Built field by field, so a new private field cannot slip out. @param {any} debate @param {string[]} availableModes */
export const presentDebate = (debate, availableModes) => ({
  id: debate._id,
  mode: debate.mode,
  status: debate.status,
  version: debate.version,
  available: availableModes.includes(debate.mode),
  topic: {
    topic_id: debate.topic.topic_id,
    title: debate.topic.title,
    proposition: debate.topic.proposition,
    category: debate.topic.category,
    sensitivity: debate.topic.sensitivity,
    is_custom: debate.topic.is_custom,
  },
  user_position: debate.user_position,
  difficulty: debate.difficulty,
  language: debate.language,
  input_mode: debate.input_mode,
  keep_audio: debate.keep_audio,
  config: debate.config,
  attempt_number: debate.attempt_number,
  rounds_completed: debate.rounds_completed,
  user_speaking_ms: debate.user_speaking_ms,
  created_at: iso(debate.created_at),
  started_at: iso(debate.started_at),
  ended_at: iso(debate.ended_at),
  last_activity_at: iso(debate.last_activity_at),
  end_reason: debate.end_reason,
  score: debate.score_summary ? { total: debate.score_summary.total, label: debate.score_summary.label } : null,
});

/** @param {any} turn */
export const presentTurn = (turn) => ({
  id: turn._id,
  sequence_number: turn.sequence_number,
  round: turn.round,
  participant: turn.participant,
  input_type: turn.input_type,
  content: turn.content,
  state: turn.state,
  created_at: iso(turn.created_at),
});
