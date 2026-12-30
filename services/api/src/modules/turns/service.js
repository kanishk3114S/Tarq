import { inTransaction, isDuplicate } from '../../platform/db.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { assertFits, turnLimits } from './rules.js';

const ID = /^trn_[0-9a-f]{32}$/;
const MAX_ATTEMPTS = 6;
/** Speech that reached us is kept, also when the debate was paused while it was on its way (FAIL-03). */
const LISTENING = ['active', 'paused'];
const inProgress = () =>
  new AppError('TURN_IN_PROGRESS', 'Your last turn is still being worked on.', { retryable: true });
const CLOSED = { is_open: false };
const GROUP_ONLY = ['mentions', 'reply_to_turn_id', 'quote'];
const onlyInGroup = () => new AppError('VALIDATION_ERROR', 'There is nobody to choose from in this debate.');

/**
 * A person's turn: create, upload, submit, retry (PRD 8.2, 37). The same way for every mode; what happens once the
 * words are known belongs to the mode.
 * @param {any} dependencies `modes` has one entry per mode: `{ admit, words, reply }`.
 */
export function createTurns({
  db,
  debates,
  turns,
  recordings,
  lifecycle,
  idempotency,
  outbox,
  own,
  modes,
  limits,
  hurry,
}) {
  const modeOf = (debate) => {
    if (!modes[debate.mode]) throw new AppError('MODE_DISABLED', 'This mode is coming soon.');
    return modes[debate.mode];
  };
  async function turnOf(userId, debateId, turnId) {
    const turn = ID.test(turnId) ? await turns.find(userId, debateId, turnId) : null;
    if (!turn) throw new AppError('NOT_FOUND', "We couldn't find that turn.");
    return turn;
  }
  async function ownTurn(userId, debateId, turnId) {
    const debate = await own(userId, debateId);
    return { debate, turn: await turnOf(userId, debateId, turnId) };
  }
  /** SOLO may take minutes and has its own queue. Somebody waits for DUO. */
  const listen = (debate, turn, requestId, session) =>
    outbox.add(
      {
        queue: debate.mode === 'solo' ? 'transcription' : 'turn',
        name: 'listen',
        job_id: `listen.${turn._id}.${turn.attempt}`,
        payload: { request_id: requestId, resource_id: turn._id },
      },
      session,
    );
  const uploadOf = async (turn) =>
    turn.state === 'uploading' ? recordings.uploadFor(await recordings.get(turn.recording_id)) : null;

  return {
    ownTurn,
    /** @param {any} userId @param {string} id @param {any} body @param {unknown} key @param {string} requestId */
    async create(userId, id, body, key, requestId) {
      const mode = modeOf(await own(userId, id));
      const turnId = newResourceId('trn');
      let resourceId;
      let replayed = false;
      try {
        ({ resourceId, replayed } = await idempotency.once({
          scope: `${userId}:turn`,
          key,
          body: { ...body, debate_id: id },
          resourceId: turnId,
          create: async (session) => {
            const debate = await own(userId, id);
            if (debate.status !== 'active') throw lifecycle.conflict();
            const open = await turns.open(id, session);
            if (open && open.state !== 'uploading') throw inProgress();
            // A recording that never arrived makes room for the one that is here now.
            if (open) await turns.update(open._id, { state: 'cancelled', ...CLOSED }, session);
            if (debate.mode !== 'group' && GROUP_ONLY.some((field) => body[field] !== undefined)) throw onlyInGroup();
            const place = await mode.admit(debate, body, session);
            assertFits(body, turnLimits(debate, limits, place.is_closing));
            const spoken = body.input_type === 'voice';
            const recording = spoken ? await recordings.prepare({ debate, turnId, sound: body }, session) : null;
            const createdTurn = await debates.addTurn(
              userId,
              id,
              {
                _id: turnId,
                participant: 'user',
                input_type: body.input_type,
                content: spoken ? '' : body.content.trim(),
                state: spoken ? 'uploading' : 'analyzing',
                is_open: true,
                recording_id: recording?._id ?? null,
                ...place,
              },
              session,
            );
            if (!createdTurn) throw lifecycle.conflict();
            if (!spoken) await mode.words(debate, createdTurn, requestId, session);
          },
        }));
      } catch (error) {
        if (isDuplicate(error, 'one_open_turn')) throw inProgress();
        throw error;
      }
      if (body.input_type === 'text') hurry(requestId);
      const turn = replayed ? (await ownTurn(userId, id, resourceId)).turn : await turnOf(userId, id, resourceId);
      return { turn, upload: await uploadOf(turn) };
    },

    /** UPLOAD-03. Saying it twice changes nothing. @param {any} userId @param {string} id @param {string} turnId @param {string} requestId */
    async submit(userId, id, turnId, requestId) {
      const { debate, turn } = await ownTurn(userId, id, turnId);
      if (turn.participant !== 'user' || turn.state === 'cancelled') throw lifecycle.conflict();
      if (turn.state !== 'uploading') return turn;
      if (!LISTENING.includes(debate.status)) throw lifecycle.conflict();
      const recording = await recordings.get(turn.recording_id);
      await recordings.verify(recording);
      await inTransaction(db, async (session) => {
        const next = await turns.advance(turnId, ['uploading'], { state: 'transcribing' }, session);
        if (!next) return;
        await recordings.accept(recording, session);
        await listen(debate, next, requestId, session);
        if (recording.keep) {
          const payload = { request_id: requestId, resource_id: recording._id };
          await outbox.add({ queue: 'media', name: 'playback', job_id: `media.${recording._id}`, payload }, session);
        }
      });
      hurry(requestId);
      return turns.get(turnId);
    },

    /** Only a mode that shows what was heard before it counts has these two. @param {any} userId @param {string} id @param {string} turnId @param {object} body @param {string} requestId */
    async send(userId, id, turnId, body, requestId) {
      const { debate, turn } = await ownTurn(userId, id, turnId);
      const mode = modeOf(debate);
      if (!mode.send || turn.participant !== 'user') throw lifecycle.conflict();
      await mode.send(debate, turn, body, requestId);
      hurry(requestId);
      return turns.get(turnId);
    },
    /** @param {any} userId @param {string} id @param {string} turnId */
    async discard(userId, id, turnId) {
      const { debate, turn } = await ownTurn(userId, id, turnId);
      const mode = modeOf(debate);
      if (!mode.discard || turn.participant !== 'user') throw lifecycle.conflict();
      await mode.discard(debate, turn);
      return turns.get(turnId);
    },

    /** TURN-03: only the stage that failed runs again. @param {any} userId @param {string} id @param {string} turnId @param {string} requestId */
    async retry(userId, id, turnId, requestId) {
      const { debate, turn } = await ownTurn(userId, id, turnId);
      if (turn.state !== 'failed' || !turn.retryable || debate.status !== 'active') throw lifecycle.conflict();
      if (turn.attempt >= MAX_ATTEMPTS)
        throw new AppError('QUOTA_EXCEEDED', 'This turn was tried too often. Say it again.');
      const clean = { failed_stage: null, error_code: null, retryable: false };
      try {
        await inTransaction(db, async (session) => {
          if (turn.failed_stage === 'llm') {
            await modeOf(debate).reply(debate, turn, clean, requestId, session);
            return;
          }
          const next = await turns.again(turnId, { ...clean, state: 'transcribing', is_open: true }, session);
          if (!next) throw lifecycle.conflict();
          await listen(debate, next, requestId, session);
        });
      } catch (error) {
        if (isDuplicate(error, 'one_open_turn')) throw inProgress();
        throw error;
      }
      hurry(requestId);
      return turns.get(turnId);
    },
    /** @param {any} userId @param {string} id @param {number} after @param {number} limit */
    async page(userId, id, after, limit) {
      await own(userId, id);
      return turns.page(userId, id, after, limit);
    },
  };
}
