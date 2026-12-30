import { timingSafeEqual } from 'node:crypto';
import { hmac } from '../../platform/crypto.js';
import { AppError } from '../../platform/errors.js';
import { newResourceId } from '../../platform/ids.js';
import { join } from './join-audio.js';

const gone = () => new AppError('NOT_FOUND', 'That sentence is no longer here. The text is.');

/**
 * Spoken sentences wait ten minutes in Redis and are never written anywhere else, unless the person keeps audio
 * (FLOW-02, TTS-06). An `<audio>` element cannot send a header, so the address carries a short-lived signature.
 * @param {{redis: import('ioredis').Redis, turns: any, recordings: any, secret: string, origin: string, rules: any}} dependencies
 */
export function createReplyAudio({ redis, turns, recordings, secret, origin, rules }) {
  const keyOf = (turnId, index) => `audio:${turnId}:${index}`;
  const signature = (turnId, index, until) => hmac(secret, 'reply-audio', turnId, String(index), String(until));
  return {
    /** @param {any} turn @param {number} index */
    url(turn, index) {
      const until = Math.floor(Date.now() / 1000) + rules.token_seconds;
      const token = `${until}.${signature(turn._id, index, until)}`;
      return `${origin}/api/v1/debates/${turn.debate_id}/turns/${turn._id}/audio/${index}?token=${token}`;
    },
    /** @param {any} turn @param {{index: number, mime: string, duration_ms: number, data_b64: string}} line */
    async keep(turn, { index, mime, duration_ms, data_b64: data }) {
      await redis.set(keyOf(turn._id, index), data, 'EX', rules.buffer_seconds);
      await turns.addAudio(turn._id, { index, mime, duration_ms }, new Date(Date.now() + rules.buffer_seconds * 1000));
    },
    /** @param {{debateId: string, turnId: string, index: string, token: unknown}} address @returns {Promise<{body: Buffer, mime: string}>} */
    async open({ debateId, turnId, index, token }) {
      const [until, given] = typeof token === 'string' ? token.split('.') : [];
      const right = Buffer.from(signature(turnId, index, until));
      const sent = Buffer.from(given ?? '');
      if (sent.length !== right.length || !timingSafeEqual(sent, right) || Number(until) * 1000 < Date.now())
        throw gone();
      const [turn, data] = await Promise.all([turns.get(turnId), redis.get(keyOf(turnId, index))]);
      if (turn?.debate_id !== debateId) throw gone();
      const part = turn.audio.find((item) => String(item.index) === index);
      if (!part || !data) throw gone();
      return { body: Buffer.from(data, 'base64'), mime: part.mime };
    },
    /** All sentences were made. @param {any} debate @param {string} turnId */
    async finish(debate, turnId) {
      const turn = await turns.get(turnId);
      if (!turn) return;
      if (!turn.audio.length) {
        await turns.update(turnId, { audio_status: 'unavailable' });
        return;
      }
      if (turn.audio_status === 'pending') await turns.update(turnId, { audio_status: 'ready' });
      if (!debate.keep_audio) return;
      const parts = turn.audio.toSorted((a, b) => a.index - b.index);
      const sound = await Promise.all(parts.map(({ index }) => redis.getBuffer(keyOf(turnId, index))));
      if (sound.some((part) => part === null)) return;
      const mime = parts[0].mime;
      const joined = join(
        sound.map((part) => Buffer.from(part.toString(), 'base64')),
        mime,
      );
      if (!joined) return;
      const total = parts.reduce((sum, { duration_ms: ms }) => sum + ms, 0);
      await recordings.store({ id: newResourceId('rec'), debate, turnId, mime, body: joined, durationMs: total });
    },
  };
}
