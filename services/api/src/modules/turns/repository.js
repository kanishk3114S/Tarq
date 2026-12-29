import mongoose from 'mongoose';

const { trusted } = mongoose;
const WORKING = ['transcribing', 'analyzing', 'generating_response', 'generating_audio'];

/** What was said, after the debate itself decided that it may be added. @param {import('mongoose').Connection} connection */
export function createTurnRepository(connection) {
  const Turn = connection.model('DebateTurn');
  const after = { returnDocument: 'after', runValidators: true };
  return {
    /** @param {string} id */
    get: (id) => Turn.findById(id).lean(),
    /** @param {any} userId @param {string} debateId @param {string} id */
    find: (userId, debateId, id) => Turn.findOne({ _id: id, debate_id: debateId, user_id: userId }).lean(),
    /** @param {string} id @param {object} changes @param {import('mongoose').ClientSession} [session] */
    update: (id, changes, session) =>
      Turn.findOneAndUpdate({ _id: id }, { $set: changes }, { ...after, session }).lean(),
    /** TURN-03. Null when it is no longer in one of these states. @param {string} id @param {string[]} from @param {object} changes @param {import('mongoose').ClientSession} [session] */
    advance: (id, from, changes, session) =>
      Turn.findOneAndUpdate(
        { _id: id, state: trusted({ $in: from }) },
        { $set: changes },
        { ...after, session },
      ).lean(),
    /** @param {string} id @param {import('mongoose').ClientSession} session */
    again: (id, changes, session) =>
      Turn.findOneAndUpdate(
        { _id: id, state: 'failed' },
        { $set: changes, $inc: { attempt: 1 } },
        { ...after, session },
      ).lean(),
    /** @param {string} id @param {{index: number, mime: string, duration_ms: number}} part @param {Date} until */
    addAudio: (id, part, until) =>
      Turn.updateOne({ _id: id }, { $push: { audio: part }, $set: { audio_until: until } }),

    /** @param {string} debateId @param {import('mongoose').ClientSession} [session] */
    open: (debateId, session) =>
      Turn.findOne({ debate_id: debateId, participant: 'user', is_open: true })
        .session(session ?? null)
        .lean(),
    /** @param {string} debateId @param {import('mongoose').ClientSession} [session] */
    newestReply: (debateId, session) =>
      Turn.findOne({ debate_id: debateId, participant: 'opponent' })
        .sort({ sequence_number: -1 })
        .session(session ?? null)
        .lean(),
    /** Somebody is still working on something. An upload that never came does not count. @param {string} debateId */
    busy: async (debateId) => (await Turn.exists({ debate_id: debateId, state: trusted({ $in: WORKING }) })) !== null,
    /** SOLO judges one speech: the newest whose words are known. @param {string} debateId */
    newestSpeech: (debateId) =>
      Turn.findOne({ debate_id: debateId, participant: 'user', state: 'completed', content: trusted({ $ne: '' }) })
        .sort({ sequence_number: -1 })
        .lean(),
    /** Everything that was really said, in order. @param {string} debateId @param {import('mongoose').ClientSession} [session] */
    spoken: (debateId, session) =>
      Turn.find({
        debate_id: debateId,
        content: trusted({ $ne: '' }),
        state: trusted({ $nin: ['cancelled', 'uploading', 'transcribing'] }),
      })
        .sort({ sequence_number: 1 })
        .limit(100)
        .session(session ?? null)
        .lean(),
    /** Which of these turns are part of what was said, and in what order. @param {string[]} ids @returns {Promise<Map<string, number>>} */
    counted: async (ids) => {
      const rows = await Turn.find({ _id: trusted({ $in: ids }), participant: 'user', state: 'completed' })
        .select('sequence_number')
        .lean();
      return new Map(rows.map((row) => [row._id, row.sequence_number]));
    },
    /** Recordings that were turned into words cost money, so they are counted (COST-01). @param {string} debateId @param {import('mongoose').ClientSession} session */
    heard: (debateId, session) =>
      Turn.countDocuments({
        debate_id: debateId,
        input_type: 'voice',
        state: trusted({ $nin: ['uploading'] }),
        transcript_id: trusted({ $ne: null }),
      }).session(session),
    /** @param {string} debateId @param {import('mongoose').ClientSession} [session] */
    hasFailed: async (debateId, session) =>
      (await Turn.exists({ debate_id: debateId, participant: trusted({ $ne: 'user' }), state: 'failed' }).session(
        session ?? null,
      )) !== null,
    /** An answer that never came makes room. @param {string} debateId @param {import('mongoose').ClientSession} session */
    dropFailed: (debateId, session) =>
      Turn.updateMany(
        { debate_id: debateId, participant: trusted({ $ne: 'user' }), state: 'failed' },
        { $set: { state: 'cancelled', retryable: false } },
        { session },
      ),
    /** An earlier take makes room for the next one. @param {string} debateId @param {import('mongoose').ClientSession} session */
    supersede: (debateId, session) =>
      Turn.updateMany(
        { debate_id: debateId, participant: 'user', state: trusted({ $in: ['completed', 'failed'] }) },
        { $set: { state: 'cancelled', is_open: false } },
        { session },
      ),
    /** @param {any} userId @param {string} debateId @param {number} afterNumber @param {number} limit */
    page: (userId, debateId, afterNumber, limit) =>
      Turn.find({
        user_id: userId,
        debate_id: debateId,
        state: trusted({ $ne: 'cancelled' }),
        sequence_number: trusted({ $gt: afterNumber }),
      })
        .sort({ sequence_number: 1 })
        .limit(limit)
        .lean(),
    /** TURN-06. @param {{participant?: string, states?: string[], before: Date, limit: number}} what */
    stuck: ({ states = WORKING, before, limit }) =>
      Turn.find({ state: trusted({ $in: states }), updated_at: trusted({ $lt: before }) })
        .limit(limit)
        .lean(),
  };
}
