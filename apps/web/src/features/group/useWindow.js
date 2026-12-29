import { useEffect, useRef, useState } from 'react';

const TICK_MS = 250;
/** When telling the server failed, it is told again after this. */
const AGAIN_MS = 5000;

/**
 * The person's time on the floor. It stands still while they speak, and starts again after an agent's voice, because
 * nobody can answer what they are still listening to.
 * @param {{endsAt: string | null, late: number, length_ms: number, running: boolean, listening: boolean, onEnd: () => void}} options
 *   `late` is how far the clock of the server is ahead. @returns {number | null} Seconds left.
 */
export function useWindow({ endsAt, late, length_ms: length, running, listening, onEnd }) {
  const [now, setNow] = useState(() => Date.now());
  const [held, setHeld] = useState({ window: /** @type {string | null} */ (null), until: 0 });
  const newest = useRef({ endsAt, onEnd });
  useEffect(() => {
    newest.current = { endsAt, onEnd };
  });
  useEffect(() => {
    if (!listening) return undefined;
    return () => setHeld({ window: newest.current.endsAt, until: Date.now() + length });
  }, [listening, length]);

  const ends = endsAt ? Math.max(Date.parse(endsAt) - late, held.window === endsAt ? held.until : 0) : null;
  const on = running && !listening && ends !== null;
  useEffect(() => {
    if (!on) return undefined;
    let told = 0;
    const tick = (isFirst) => {
      const at = Date.now();
      setNow(at);
      if (isFirst || at < ends || at - told < AGAIN_MS) return;
      told = at;
      newest.current.onEnd();
    };
    // An agent's voice that just ended moves the end, and that comes a moment later.
    tick(true);
    const timer = setInterval(tick, TICK_MS, false);
    return () => clearInterval(timer);
  }, [on, ends]);
  return on ? Math.max(0, Math.ceil((ends - now) / 1000)) : null;
}
