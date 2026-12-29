import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';

const ID = /^rec_[0-9a-f]{32}$/;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BATCH = 200;
const PLAYBACK_TYPE = 'audio/mp4';
const missing = () => new AppError('NOT_FOUND', "We couldn't find that recording.");

/** @param {any} row */
const present = (row) => ({
  id: row._id,
  turn_id: row.turn_id,
  kind: row.kind,
  mime_type: row.mime_type,
  size_bytes: row.size,
  duration_ms: row.duration_ms,
  created_at: row.created_at.toISOString(),
  delete_after: row.delete_after?.toISOString() ?? null,
});

/**
 * Sound: where it goes, who may hear it, and when it is gone (PRD 48, 53.3, STORE-01 to STORE-03).
 * @param {{recordings: ReturnType<typeof import('./repository.js').createRecordingRepository>, storage: ReturnType<typeof import('../../platform/storage.js').createStorage>, consents: any, users: any, ai: any, rules: any, logger: import('pino').Logger, now?: () => number}} dependencies
 */
export function createRecordings({ recordings, storage, consents, users, ai, rules, logger, now = Date.now }) {
  /** The object first: a row without an object is harmless, an object without a row is forgotten sound. */
  async function destroy(row) {
    await recordings.update(row._id, { status: 'deleting' });
    await storage.remove(row.object_key);
    await recordings.update(row._id, { status: 'deleted', delete_after: null });
    logger.info({ event: 'recording.deleted', recording_id: row._id, debate_id: row.debate_id });
  }
  const destroyAll = async (rows) => {
    for (const row of rows) await destroy(row);
  };
  const keepUntil = (setting) => (setting === 'forever' ? null : new Date(now() + Number(setting) * DAY_MS));

  return {
    /** A row and an address for one upload. The key is random and says nothing (UPLOAD-01). */
    async prepare({ debate, turnId, sound }, session) {
      const id = newResourceId('rec');
      const consent = debate.keep_audio ? await consents.newest(debate.user_id, 'audio_retention') : null;
      return recordings.create(
        {
          _id: id,
          debate_id: debate._id,
          turn_id: turnId,
          user_id: debate.user_id,
          kind: 'user_original',
          object_key: `recordings/${newResourceId('obj').slice(4)}/original`,
          mime_type: sound.mime_type,
          size: sound.size_bytes,
          duration_ms: sound.duration_ms,
          checksum: sound.checksum,
          keep: debate.keep_audio,
          consent_id: consent?.granted ? String(consent._id) : null,
          delete_after: new Date(now() + rules.unsubmitted_hours * HOUR_MS),
        },
        session,
      );
    },
    /** @param {any} row */
    async uploadFor(row) {
      const seconds = rules.upload_minutes * 60;
      return {
        url: await storage.uploadUrl(row.object_key, { contentType: row.mime_type, contentLength: row.size, seconds }),
        headers: { 'content-type': row.mime_type },
        expires_at: new Date(now() + seconds * 1000).toISOString(),
        max_bytes: row.size,
      };
    },
    /** UPLOAD-03: what is really there, before anything is paid for. @param {any} row */
    async verify(row) {
      const found = await storage.head(row.object_key);
      if (!found) throw new AppError('BAD_REQUEST', 'The recording has not arrived yet.', { retryable: true });
      if (found.size !== row.size || found.type.split(';')[0] !== row.mime_type) {
        throw new AppError('UNSUPPORTED_AUDIO', 'That file is not the recording we expected.');
      }
    },
    /** It arrived. Without consent it stays until its words are safe, and never past a day after the end. */
    accept: (row, session, until = null) =>
      recordings.update(row._id, { status: 'ready', delete_after: until }, session),
    get: recordings.get,
    sourceUrl: (row) => storage.downloadUrl(row.object_key),

    /** The words are confirmed (STORE-03). */
    async confirmed(debate) {
      const rows = (await recordings.all({ debate_id: debate._id })).filter(({ status }) => status === 'ready');
      await destroyAll(rows.filter(({ keep }) => !keep));
      const kept = rows.filter(({ keep }) => keep);
      if (!kept.length) return;
      const user = await users.find(debate.user_id);
      const until = keepUntil(user?.settings.privacy.audio_retention ?? '30');
      if (until) await recordings.deleteBy({ debate_id: debate._id, keep: true }, until);
    },
    /** @param {any} debate @param {import('mongoose').ClientSession} session */
    debateOver: (debate, session) =>
      recordings.deleteBy(
        { debate_id: debate._id, keep: false },
        new Date(now() + rules.after_end_hours * HOUR_MS),
        session,
      ),
    /** @param {string} turnId */
    discardTurn: async (turnId) => destroyAll(await recordings.all({ turn_id: turnId })),

    /** STORE-02. The copy that plays everywhere. Where no converter is installed the original is played. */
    async makeCopy({ id, requestId, signal }) {
      const row = await recordings.get(id);
      if (!row || row.status !== 'ready' || !row.keep || row.mime_type === PLAYBACK_TYPE) return;
      if ((await recordings.all({ turn_id: row.turn_id, kind: 'user_playback' })).length) return;
      const key = row.object_key.replace(/original$/, 'playback');
      const answer = await ai.ask({
        path: '/internal/v1/media/playback',
        contract: 'media-playback-result',
        requestId,
        signal,
        firstByteMs: 240_000,
        body: {
          recording_id: id,
          source_url: await storage.downloadUrl(row.object_key),
          target_url: await storage.uploadUrl(key, { contentType: PLAYBACK_TYPE, seconds: 600 }),
          mime_type: row.mime_type,
          max_bytes: 26_214_400,
        },
      });
      logger.info({ event: 'recording.copied', recording_id: id, outcome: answer.status, request_id: requestId });
      if (answer.status === 'failed') throw new AppError('INTERNAL_ERROR', 'The copy could not be made.');
      if (answer.status !== 'ok') return;
      await recordings.create({
        ...row,
        _id: newResourceId('rec'),
        kind: 'user_playback',
        object_key: key,
        mime_type: answer.mime_type,
        size: answer.size_bytes,
        duration_ms: answer.duration_ms,
        checksum: null,
      });
    },

    /** What the opponent said, for people who keep audio (FLOW-02). */
    async store({ id, debate, turnId, mime, body, durationMs }) {
      const key = `recordings/${newResourceId('obj').slice(4)}/reply`;
      const user = await users.find(debate.user_id);
      await storage.put(key, body, mime);
      await recordings.create({
        _id: id,
        debate_id: debate._id,
        turn_id: turnId,
        user_id: debate.user_id,
        kind: 'ai_reply',
        object_key: key,
        mime_type: mime,
        size: body.length,
        duration_ms: durationMs,
        status: 'ready',
        keep: true,
        delete_after: keepUntil(user?.settings.privacy.audio_retention ?? '30'),
      });
    },

    /** @param {any} userId @param {string} debateId */
    list: async (userId, debateId) => (await recordings.list(userId, debateId)).map(present),
    /** @param {any} userId @param {string} id */
    async access(userId, id) {
      const row = ID.test(id) ? await recordings.find(userId, id) : null;
      if (!row) throw missing();
      return {
        url: await storage.downloadUrl(row.object_key),
        expires_at: new Date(now() + rules.access_seconds * 1000).toISOString(),
        mime_type: row.mime_type,
        duration_ms: row.duration_ms,
      };
    },
    /** The sound of one turn in every form it has. The words stay. @param {any} userId @param {string} id */
    async remove(userId, id) {
      const row = ID.test(id) ? await recordings.find(userId, id) : null;
      if (!row) throw missing();
      await destroyAll(await recordings.all({ turn_id: row.turn_id }));
      return { id, status: 'deleted' };
    },
    /** @param {any} userId */
    async removeAll(userId) {
      const rows = await recordings.all({ user_id: userId });
      await destroyAll(rows);
      return rows.length;
    },

    /** How many a shorter time would delete, asked before it is chosen (REC). @param {any} userId @param {number} days */
    countExpiring: (userId, days) => recordings.countKeptBefore(userId, new Date(now() - days * DAY_MS)),
    /** The new time counts from the day a recording was made. @param {any} userId @param {string} setting */
    async retime(userId, setting) {
      for (const { _id: id, created_at: at } of await recordings.kept(userId)) {
        const until = setting === 'forever' ? null : new Date(at.getTime() + Number(setting) * DAY_MS);
        await recordings.update(id, { delete_after: until });
      }
    },

    async sweep() {
      const rows = await recordings.due(new Date(now()), BATCH);
      await destroyAll(rows);
      return rows.length;
    },
    /** @param {object} where */
    async erase(where) {
      for (const row of await recordings.all(where)) await storage.remove(row.object_key);
      await recordings.forget(where);
    },
  };
}
