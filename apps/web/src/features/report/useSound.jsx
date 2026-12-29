import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from '../../app/session-context.js';

/** Which recording to play for each turn. A copy every browser can play wins over the original. @param {any[]} recordings */
export function tracksOf(recordings) {
  const byTurn = new Map();
  for (const recording of recordings) {
    if (recording.kind === 'ai_reply') continue;
    if (!byTurn.has(recording.turn_id) || recording.kind === 'user_playback') byTurn.set(recording.turn_id, recording);
  }
  return Array.from(byTurn.values()).toSorted((a, b) => a.created_at.localeCompare(b.created_at));
}

/**
 * Plays the recordings of a debate, one after the other. Addresses are short lived, so each is asked for right before it
 * is needed and never kept anywhere (STORE-04).
 * @param {any[]} tracks
 */
export function useSound(tracks) {
  const { session } = useSession();
  const element = useRef(/** @type {HTMLAudioElement | null} */ (null));
  const loaded = useRef('');
  const [state, setState] = useState({ track: 0, time: 0, playing: false, failed: false, speed: 1 });
  const change = (changes) => setState((now) => ({ ...now, ...changes }));

  const load = useCallback(
    async (index) => {
      const audio = element.current;
      const track = tracks[index];
      if (!audio || !track || loaded.current === track.id) return audio;
      const { data } = await session.request(`/recordings/${track.id}/access`);
      loaded.current = track.id;
      audio.src = data.url;
      return audio;
    },
    [tracks, session],
  );
  const playFrom = useCallback(
    async (index, seconds) => {
      setState((now) => ({ ...now, track: index, time: seconds, failed: false }));
      try {
        const audio = await load(index);
        if (!audio) return;
        audio.currentTime = seconds;
        await audio.play();
      } catch (error) {
        if (error.name !== 'AbortError') setState((now) => ({ ...now, failed: true, playing: false }));
      }
    },
    [load],
  );
  useEffect(() => {
    if (element.current) element.current.playbackRate = state.speed;
  }, [state.speed, state.track, state.playing]);

  return {
    ...state,
    length: (tracks[state.track]?.duration_ms ?? 0) / 1000,
    playFrom,
    toggle() {
      if (state.playing) element.current?.pause();
      else void playFrom(state.track, element.current?.ended ? 0 : state.time);
    },
    /** @param {number} seconds */
    seek(seconds) {
      const time = Math.max(0, Math.min(seconds, (tracks[state.track]?.duration_ms ?? 0) / 1000));
      change({ time });
      if (loaded.current === tracks[state.track]?.id && element.current) element.current.currentTime = time;
    },
    setSpeed: (speed) => change({ speed }),
    element: (
      // eslint-disable-next-line jsx-a11y/media-has-caption -- the words stand below it (A11Y-03)
      <audio
        ref={element}
        preload="none"
        onPlay={() => change({ playing: true })}
        onPause={() => change({ playing: false })}
        onTimeUpdate={({ currentTarget }) => change({ time: currentTarget.currentTime })}
        onError={() => loaded.current && change({ failed: true, playing: false })}
        onEnded={() => state.track + 1 < tracks.length && void playFrom(state.track + 1, 0)}
      />
    ),
  };
}
