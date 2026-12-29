import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { localAudio } from '../../lib/local-audio.js';
import { IDLE, createRecorder } from '../../lib/recorder.js';
import { sendTake } from '../../lib/upload.js';

const NOT_SENDING = Object.freeze({ busy: false, part: 0, offline: false, error: null });

/** Keeps the screen on while somebody speaks (ROOM-05). Not every browser can, and nothing depends on it. */
function useAwake(on) {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return undefined;
    let lock = null;
    let over = false;
    const ask = async () => {
      try {
        lock = await navigator.wakeLock.request('screen');
        if (over) await lock.release();
      } catch {
        // Low battery, for example.
      }
    };
    const again = () => document.visibilityState === 'visible' && void ask();
    void ask();
    document.addEventListener('visibilitychange', again);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', again);
      lock?.release().catch(() => {});
    };
  }, [on]);
}

/**
 * Speaking, from the microphone to the server, the same way in every mode: one take at a time, safe on this device from
 * the first second until the server has understood it.
 * @param {{debateId: string, to?: {path: string, item: string}, limits: {stop_ms: number, longest_ms: number, pauses?: number, paused_ms?: number}, onSent: (turn: any) => void}} options
 *   `to` is for a recording that is no turn of the debate. `debateId` is then only the name it is kept under here.
 */
export function useTake({ debateId, to, limits, onSent }) {
  const { session, user } = useSession();
  const owner = user.id;
  const store = localAudio();
  const recorder = useRef(/** @type {ReturnType<typeof createRecorder> | null} */ (null));
  const cancelling = useRef(/** @type {AbortController | null} */ (null));
  const [take, setTake] = useState(/** @type {import('../../lib/local-audio.js').Take | null} */ (null));
  const [saved, setSaved] = useState(
    /** @type {import('../../lib/local-audio.js').Take | null | undefined} */ (undefined),
  );
  const [state, setState] = useState(IDLE);
  const [sending, setSending] = useState(NOT_SENDING);
  useAwake(state.phase === 'recording');

  // What an earlier visit left behind (SOLO-04).
  useEffect(() => {
    let over = false;
    store
      .sweep()
      .then(() => store.latest(owner, debateId))
      .then(
        (found) => !over && setSaved(found),
        () => !over && setSaved(null),
      );
    return () => {
      over = true;
      cancelling.current?.abort();
      void recorder.current?.close();
      recorder.current = null;
    };
  }, [store, owner, debateId]);

  const listen = useCallback(
    async (mine) => {
      void recorder.current?.close();
      recorder.current = createRecorder({ store, take: mine, limits, onChange: setState });
      setTake(mine);
      setSaved(null);
      setSending(NOT_SENDING);
      setState({ ...IDLE, elapsed_ms: mine.elapsed_ms });
      await recorder.current.start();
    },
    [store, limits],
  );
  const drop = useCallback(async () => {
    await recorder.current?.close();
    recorder.current = null;
    setTake(null);
    setSaved(null);
    setState(IDLE);
    setSending(NOT_SENDING);
    await store.removeAll(debateId);
  }, [store, debateId]);

  /** Sends what was recorded. The copy here stays until the server has understood it. */
  const send = useCallback(
    async ({ closing = false, about = {}, which = null } = {}) => {
      const id = (which ?? take ?? saved)?.id;
      const mine = id && (await store.change(id, {}));
      if (!mine || cancelling.current) return;
      const cancel = new AbortController();
      cancelling.current = cancel;
      setSending({ ...NOT_SENDING, busy: true });
      try {
        const turn = await sendTake({
          request: session.request.bind(session),
          store,
          take: mine,
          debateId,
          ...to,
          closing,
          about,
          longest_ms: limits.longest_ms,
          signal: cancel.signal,
          onProgress: (part) => setSending((now) => ({ ...now, part })),
          onOffline: (offline) => setSending((now) => ({ ...now, offline })),
        });
        setSending(NOT_SENDING);
        onSent(turn);
      } catch (error) {
        setSending({ ...NOT_SENDING, error: cancel.signal.aborted ? null : error });
      } finally {
        cancelling.current = null;
      }
    },
    [take, saved, store, session, debateId, to, limits, onSent],
  );

  return useMemo(
    () => ({
      ...state,
      take,
      /** `undefined` until the device was looked at. */
      saved,
      sending,
      store,
      level: () => recorder.current?.level() ?? 0,
      /** A new take. The one before it is gone (only the last is kept). */
      async begin() {
        const number = (take?.number ?? saved?.number ?? 0) + 1;
        await store.removeAll(debateId);
        await listen(await store.begin({ owner, debateId, number }));
      },
      /** Goes on with a take from before, or one that was paused. */
      async goOn() {
        if (recorder.current) await recorder.current.start();
        else if (saved) await listen(saved);
      },
      /** Takes what was saved as it is. */
      useSaved() {
        setTake(saved);
        setState({ ...IDLE, elapsed_ms: saved?.elapsed_ms ?? 0, phase: 'finished' });
        setSaved(null);
      },
      pause: () => recorder.current?.pause(),
      stop: () => recorder.current?.stop(),
      drop,
      send,
      cancel: () => cancelling.current?.abort(),
    }),
    [state, take, saved, sending, store, listen, drop, send, owner, debateId],
  );
}
