import { useCallback, useEffect, useRef, useState } from 'react';
import { useTake } from './useTake.js';

const SHORTEST_MS = 1000;
const SLACK_MS = 4000;

/** Which rule holds for the next thing somebody says. @param {number} seconds */
export const rulesFor = (seconds) => ({ seconds, stop_ms: seconds * 1000, longest_ms: seconds * 1000 + SLACK_MS });

/**
 * Speaking in a live debate: letting go of the button sends it, and the copy on this device goes once the words are there.
 * @param {{debateId: string, limits: any, mine: any, send: {closing?: boolean, about?: object}, onSent: (turn: any) => void}} options
 *   `mine` is the newest turn of the person. `send` goes along with what is said.
 */
export function useTalk({ debateId, limits, mine, send, onSent }) {
  const take = useTake({ debateId, limits, onSent });
  const { store, begin } = take;
  const [tooShort, setTooShort] = useState(false);
  const sentOne = useRef('');
  useEffect(() => {
    const id = take.take?.id;
    if (take.phase !== 'finished' || !id || sentOne.current === id) return;
    sentOne.current = id;
    if (take.elapsed_ms < SHORTEST_MS) void take.drop().then(() => setTooShort(true));
    else void take.send(send);
  }, [take, send]);
  const understood = mine && !['uploading', 'transcribing', 'failed'].includes(mine.state) ? mine.id : '';
  useEffect(() => {
    if (understood) void store.removeAll(debateId).catch(() => {});
  }, [understood, store, debateId]);
  const start = useCallback(() => {
    setTooShort(false);
    void begin();
  }, [begin]);
  return {
    take,
    tooShort,
    start,
    recording: ['requesting', 'working', 'recording'].includes(take.phase),
    resend: () => void take.send(send),
  };
}
