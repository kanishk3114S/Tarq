/**
 * Everything the person can do in a discussion, as requests. The server answers with who is next, so the page never has
 * to guess.
 * @param {{room: any, work: ReturnType<typeof import('../room/useWork.js').useWork>, about: object, onSaid: () => void}} options
 */
export function useSteps({ room, work, about, onSaid }) {
  const { debate } = room.data;
  const path = `/debates/${debate.id}`;
  const look = () => room.look().catch(() => {});
  /** Hand and pass answer with the whole room. @param {'hand' | 'pass'} name @param {object} body */
  const steer = async (name, body) => {
    const data = await work.post(name, `${path}/${name}`, { body });
    if (data) room.put(data);
    return Boolean(data);
  };
  return {
    hand: (raised) => steer('hand', { raised }),
    pass: (reason = 'pass') => steer('pass', { reason }),
    /** @param {string} content */
    async write(content) {
      const made = await work.post('write', `${path}/turns`, { body: { input_type: 'text', content, ...about } });
      if (!made) return false;
      onSaid();
      await room.look().catch(() => room.show(made.turn));
      return true;
    },
    /** @param {any} turn */
    async retry(turn) {
      if (await work.post('retry', `${path}/turns/${turn.id}/retry`)) await look();
    },
    /** What was heard is right, or right now. @param {any} turn @param {string} [content] */
    async send(turn, content) {
      if (await work.post('send', `${path}/turns/${turn.id}/send`, { body: content ? { content } : {} })) await look();
    },
    /** @param {any} turn */
    async discard(turn) {
      if (await work.post('discard', `${path}/turns/${turn.id}/discard`)) await look();
    },
  };
}
