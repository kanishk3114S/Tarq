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
  time_factor: debate.time_factor ?? 1,
  attempt_number: debate.attempt_number,
  switched_from: debate.switched_from ?? null,
  rounds_completed: debate.rounds_completed,
  user_speaking_ms: debate.user_speaking_ms,
  created_at: iso(debate.created_at),
  started_at: iso(debate.started_at),
  ended_at: iso(debate.ended_at),
  last_activity_at: iso(debate.last_activity_at),
  end_reason: debate.end_reason,
  report_possible: debate.status === 'abandoned' && debate.enough_words,
  score: debate.score_summary ? { total: debate.score_summary.total, label: debate.score_summary.label } : null,
});

/** @param {any} turn @param {((turn: any, index: number) => string) | null} [audioUrl] Makes a fresh address for one sentence. */
export const presentTurn = (turn, audioUrl = null) => ({
  id: turn._id,
  sequence_number: turn.sequence_number,
  round: turn.round,
  participant: turn.participant,
  input_type: turn.input_type,
  content: turn.content,
  state: turn.state,
  failed_stage: turn.failed_stage,
  error_code: turn.error_code,
  retryable: turn.retryable,
  audio_status: turn.audio_status,
  audio:
    audioUrl && turn.audio_until > new Date()
      ? turn.audio.map(({ index, duration_ms }) => ({ index, url: audioUrl(turn, index), duration_ms }))
      : [],
  move: turn.move,
  is_closing: turn.is_closing,
  mentions: turn.mentions,
  reply_to_turn_id: turn.reply_to_turn_id,
  quote: turn.quote,
  created_at: iso(turn.created_at),
});
