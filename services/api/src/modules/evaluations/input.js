import { sha256 } from '../../platform/crypto.js';

const PREFIX = { user: 'U', opponent: 'O', agent_a: 'A', agent_b: 'B', moderator: 'M' };

/**
 * What the evaluator is given (EVAL-02): numbered turns, no name, no earlier score, no difficulty.
 * @param {any} debate @param {any[]} turns In order. @param {any[]} transcripts @param {boolean} checked
 */
export function evaluationInput(debate, turns, transcripts, checked) {
  const heard = new Map(transcripts.map((row) => [row.turn_id, row]));
  const counts = {};
  const rows = [];
  const labels = [];
  for (const turn of turns) {
    if (!turn.content.trim()) continue;
    const letter = PREFIX[turn.participant];
    const label = `${letter}${(counts[letter] = (counts[letter] ?? 0) + 1)}`;
    const mine = turn.participant === 'user';
    const transcript = mine ? heard.get(turn._id) : null;
    // Words that were corrected as a whole have no places in the sound any more.
    const isRewritten = transcript?.corrected_text && !transcript.corrected_segments;
    const heardAs = transcript?.corrected_segments ?? transcript?.original_segments;
    const segments = ((!isRewritten && heardAs) || [])
      .filter(({ text }) => text.trim())
      .map(({ text, start_ms, end_ms }) => ({ text, start_ms, end_ms }));
    labels.push({ label, turn_id: turn._id, round: turn.round });
    rows.push({
      id: label,
      participant: mine ? 'user' : 'context',
      text: turn.content.slice(0, 12_000),
      ...(transcript?.corrected_text ? { original_text: transcript.original_text.slice(0, 12_000) } : {}),
      ...(segments.length ? { segments } : {}),
    });
  }
  const sure = transcripts.map(({ confidence }) => confidence).filter((value) => value !== null);
  // Only SOLO has a page to check the words on, so only there a doubt stops the scoring.
  const known = debate.mode === 'solo' && !checked && sure.length > 0 && sure.length === transcripts.length;
  const body = {
    schema_version: 1,
    mode: debate.mode,
    language: debate.language,
    proposition: debate.topic.proposition,
    position: debate.user_position,
    stt_confidence: known ? sure.reduce((sum, value) => sum + value, 0) / sure.length : null,
    turns: rows,
  };
  return { body, labels, hash: sha256(JSON.stringify(body)) };
}
