import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useSession } from '../../app/session-context.js';
import { readWebConfig } from '../../lib/config.js';
import { followEvents } from '../../lib/sse-client.js';
import { IN_ROOM } from '../debates/statuses.js';
import { EMPTY, LOOK_AGAIN, isLast, reduceRoom } from './room-state.js';

const LOOK_WAIT_MS = 1000;
const LOOK_WAIT_MAX_MS = 8000;

/**
 * A room as the server knows it, live. A lost connection comes back by itself with exactly what was missed, and after
 * 30 seconds without one the room is asked for instead (EVENT-03).
 * @param {string} id
 */
export function useRoom(id) {
  const { session } = useSession();
  const queries = useQueryClient();
  const [state, send] = useReducer(reduceRoom, EMPTY);
  const newest = useRef(0);
  /** A full look. An older answer never replaces a newer one. */
  const look = useCallback(async () => {
    const mine = (newest.current += 1);
    const { data } = await session.request(`/debates/${id}/room`);
    if (mine === newest.current) send({ type: 'look', data });
    return data;
  }, [session, id]);

  useEffect(() => {
    let here = true;
    /** Something happened. Looks until it is seen, even when requests fail while the stream stays up. */
    const lookAgain = async () => {
      for (let wait = LOOK_WAIT_MS; here; wait = Math.min(wait * 2, LOOK_WAIT_MAX_MS)) {
        const before = newest.current;
        try {
          await look();
          return;
        } catch {
          await new Promise((resolve) => setTimeout(resolve, wait));
          // Somebody else has looked since.
          if (newest.current > before + 1) return;
        }
      }
    };
    const { apiBaseUrl } = readWebConfig(import.meta.env);
    const following = followEvents({
      url: `${apiBaseUrl}/debates/${id}/events`,
      fetchImpl: (url, init) => session.open(url, init),
      isTerminal: isLast,
      poll: async (signal) => ({
        event: 'state',
        data: (await session.request(`/debates/${id}/room`, { signal })).data,
      }),
      onStatus: (line) => send({ type: 'line', line }),
      onFatal: (failure) => send({ type: 'gone', failure }),
      onEvent(event) {
        send({ type: 'event', event });
        if (LOOK_AGAIN.has(event.event)) void lookAgain();
        // It can be over before the line opens. Then its first look is the only thing that ever says so.
        const isOver = event.event === 'state' && !IN_ROOM.includes(event.data.debate.status);
        if (isOver || ['debate.status', 'evaluation.ready'].includes(event.event)) {
          for (const key of [['debates'], ['dashboard'], ['notifications'], ['analytics']])
            void queries.invalidateQueries({ queryKey: key });
        }
      },
    });
    return () => {
      here = false;
      following.close();
    };
  }, [id, session, look, queries]);

  return useMemo(
    () => ({
      ...state,
      look,
      /** @param {any} data A full look that came as the answer to something else. */
      put(data) {
        newest.current += 1;
        send({ type: 'look', data });
      },
      /** @param {any} turn A turn the server just answered with. */
      show: (turn) => send({ type: 'turn', turn }),
    }),
    [state, look],
  );
}
