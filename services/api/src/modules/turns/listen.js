import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { inTransaction } from '../../platform/db.js';
import { turnLimits } from './rules.js';

/**
 * Sound to words, for every mode (PRD 49). What is saved is never paid for again (TURN-03, STT-05, JOB-04).
 * @param {any} dependencies `modes[mode].words` continues once the words are saved.
 */
export function createListener({ db, debates, turns, transcripts, recognise, events, modes, limits, hurry, logger }) {
  const publish = (turn, key, event, data) =>
    events.publishOnce(turn.debate_id, `${turn._id}:${turn.attempt}:${key}`, event, data);

  /** @param {any} turn @param {{code: string, retryable: boolean}} error */
  async function close(turn, { code, retryable }) {
    const changes = { state: 'failed', failed_stage: 'stt', error_code: code, retryable, is_open: false };
    const failed = await turns.advance(turn._id, ['transcribing'], changes);
    if (!failed) return;
    await publish(turn, 'failed', 'turn.failed', { turn_id: turn._id, code, retryable });
    logger.info({ event: 'turn.failed', turn_id: turn._id, stage: 'stt', code });
  }

  return {
    /** One job (JOB-03). @param {{id: string, requestId: string, signal: AbortSignal}} job */
    async run({ id, requestId, signal }) {
      const turn = await turns.get(id);
      if (!turn || turn.state !== 'transcribing') return;
      const debate = await debates.get(turn.debate_id);
      if (!debate) return;
      await publish(turn, 'transcribing', 'turn.stage', {
        turn_id: id,
        stage: 'transcribing',
        started_at: new Date().toISOString(),
      });
      const spoken = { id, userId: turn.user_id, recordingId: turn.recording_id, run: turn.attempt };
      const allowed = turnLimits(debate, limits, turn.is_closing);
      const job = { requestId, signal, live: debate.mode !== 'solo' };
      let words;
      try {
        words = (await transcripts.ofTurn(id)) ?? (await recognise(spoken, debate, allowed, job));
      } catch (error) {
        // Nothing gets better by trying again, so nobody waits for that.
        if (!(error instanceof AppError) || error.retryable || signal.aborted) throw error;
        await close(turn, error);
        return;
      }
      await inTransaction(db, async (session) => {
        const current = await debates.get(debate._id);
        const transcriptId = words._id ?? newResourceId('trs');
        const changes = { content: words.original_text, transcript_id: transcriptId, state: 'analyzing' };
        const next = await turns.advance(id, ['transcribing'], changes, session);
        if (!next || !current) return;
        if (!words._id) {
          const owner = { _id: transcriptId, debate_id: debate._id, turn_id: id, user_id: turn.user_id };
          await transcripts.create({ ...words, ...owner }, session);
        }
        const speaking = current.user_speaking_ms + words.duration_ms;
        const touched = await debates.touch(debate._id, { user_speaking_ms: speaking }, session);
        await modes[debate.mode].words(touched, next, requestId, session);
      });
      hurry(requestId);
      const { original_text: text, confidence } = words;
      await publish(turn, 'transcript', 'turn.transcript', { turn_id: id, text, confidence });
      if (debate.mode === 'solo') await publish(turn, 'ready', 'turn.ready', { turn_id: id });
    },
    /** No attempts are left. The recording stays, so it can be tried again. @param {string} id @param {string} code */
    async fail(id, code) {
      const turn = await turns.get(id);
      if (turn) await close(turn, { code, retryable: true });
    },
  };
}
