/**
 * Keys that make a repeated request count once (TURN-02). The same request after a lost answer gets the same key, and
 * anything else gets a new one.
 */
export function createKeys() {
  let last = { body: '', key: '' };
  return {
    /** @param {unknown} body */
    for(body) {
      const text = JSON.stringify(body);
      if (last.body !== text) last = { body: text, key: crypto.randomUUID() };
      return last.key;
    },
    /** It arrived. Doing the same again is a new wish. */
    done() {
      last = { body: '', key: '' };
    },
  };
}
