import { useCallback, useRef, useState } from 'react';
import { useSession } from '../../app/session-context.js';

/**
 * One request at a time from a button. A second tap while the first is on its way does nothing, and the same request
 * after a lost answer carries the same key (SOLO-07, TURN-02).
 */
export function useWork() {
  const { session } = useSession();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(/** @type {any} */ (null));
  const running = useRef(false);
  const last = useRef({ id: '', key: '' });
  const post = useCallback(
    /** @param {string} name @param {string} path @param {{method?: string, body?: object}} [options] */
    async (name, path, { method = 'POST', body = {} } = {}) => {
      if (running.current) return null;
      running.current = true;
      setBusy(name);
      setError(null);
      const id = JSON.stringify([path, method, body]);
      if (last.current.id !== id) last.current = { id, key: crypto.randomUUID() };
      try {
        const { data } = await session.request(path, { method, body, idempotencyKey: last.current.key });
        last.current = { id: '', key: '' };
        return data;
      } catch (failure) {
        setError(failure);
        return null;
      } finally {
        running.current = false;
        setBusy('');
      }
    },
    [session],
  );
  return { busy, error, post, fail: setError, clear: () => setError(null) };
}
