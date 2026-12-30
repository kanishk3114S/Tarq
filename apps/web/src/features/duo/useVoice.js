import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createDeviceVoice,
  createFileVoice,
  createReplyPlayer,
  deviceVoicesFor,
  forgetStarted,
  wasStartedHere,
} from '../../lib/reply-player.js';
import { sentencesOf } from '../../lib/words.js';
import { useSettings } from '../settings/useSettings.js';

/** Voices of this device. Some browsers load them late. */
function useDeviceVoices(language, wanted) {
  const [voices, setVoices] = useState(/** @type {SpeechSynthesisVoice[]} */ ([]));
  useEffect(() => {
    if (!wanted || !globalThis.speechSynthesis) return undefined;
    const look = () =>
      setVoices((before) => {
        const found = deviceVoicesFor(language);
        // The same voices again are no reason to stop the one that speaks.
        return found.length === before.length && found.every((voice, index) => voice === before[index])
          ? before
          : found;
      });
    look();
    speechSynthesis.addEventListener?.('voiceschanged', look);
    return () => speechSynthesis.removeEventListener?.('voiceschanged', look);
  }, [language, wanted]);
  return voices;
}

/**
 * What can be said of an answer: files the server made, or its sentences for the voice of this device. A page that opened
 * in the middle has only the later sentences, so it waits for the whole answer and says it from the start.
 */
export const piecesOf = (turn, live, files) => {
  if (files) return turn.audio.map(({ index, url }) => ({ index, item: { url } }));
  const sentences = live?.sentences?.[0] ? Object.entries(live.sentences) : [];
  const second = turn.participant === 'agent_b';
  if (sentences.length) return sentences.map(([index, text]) => ({ index: Number(index), item: { text, second } }));
  return turn.content && turn.state !== 'generating_response'
    ? sentencesOf(turn.content).map((text, index) => ({ index, item: { text, second } }))
    : [];
};
const isComplete = (turn, files) =>
  files ? !['none', 'pending'].includes(turn.audio_status) : turn.state !== 'generating_response';

const OPPONENT = ['opponent'];

/**
 * The voices of the others (DUO-09, DUO-12, DUO-15, GROUP-10). What arrives while the person is here plays by itself, one
 * after the other. After a reload nothing starts on its own.
 * @param {any} room @param {{speakers?: string[], start?: boolean}} [options] `start` says whether it begins switched on.
 */
export function useVoice(room, { speakers = OPPONENT, start } = {}) {
  const { debate, turns, live } = room.data;
  const { data: settings } = useSettings();
  const files = live?.voice_available ?? false;
  const deviceVoices = useDeviceVoices(debate.language, !files);
  const [on, setOn] = useState(/** @type {boolean | null} */ (null));
  const [speed, setSpeed] = useState(debate.config.speed ?? 1);
  const [status, setStatus] = useState(/** @type {'idle' | 'waiting' | 'playing' | 'blocked'} */ ('idle'));
  // Also with the voice of the device: the owner wants DUO to be heard (30 December 2026).
  const aloud = on ?? start ?? settings?.audio.autoplay ?? false;
  const volume = settings?.audio.volume ?? 1;
  const player = useMemo(() => {
    if (!files && !deviceVoices.length) return null;
    return createReplyPlayer({
      voice: files ? createFileVoice() : createDeviceVoice(deviceVoices),
      onChange: setStatus,
    });
  }, [files, deviceVoices]);
  useEffect(() => () => player?.stop(), [player]);
  useEffect(() => player?.change({ speed, volume }), [player, speed, volume]);

  const answers = useMemo(
    () => turns.filter(({ participant, state }) => speakers.includes(participant) && state !== 'cancelled'),
    [turns, speakers],
  );
  /** Answers that were complete when the page opened, and those that were said or stopped since. */
  const [atStart] = useState(() =>
    wasStartedHere(debate.id) ? [] : answers.filter((turn) => isComplete(turn, false)).map(({ id }) => id),
  );
  // Only the first room after the tap. Somebody who leaves and comes back hears nothing on its own.
  useEffect(() => forgetStarted(debate.id), [debate.id]);
  const past = useRef(new Set(atStart));
  const [speaker, setSpeaker] = useState(/** @type {string | null} */ (null));
  const speaking = useRef('');
  useEffect(() => {
    // Switched on later, it says the newest one and not everything before it.
    if (!aloud) answers.slice(0, -1).forEach(({ id }) => past.current.add(id));
    if (!player || !aloud) return;
    const next = answers.find(({ id }) => !past.current.has(id));
    // Two agents never speak over each other.
    if (!next || (status !== 'idle' && speaking.current !== next.id)) return;
    speaking.current = next.id;
    setSpeaker(next.participant);
    player.begin(next.id);
    piecesOf(next, room.voices[next.id], files).forEach(({ index, item }) => player.add(next.id, index, item));
    if (isComplete(next, files) || next.state === 'failed') {
      player.finish(next.id);
      past.current.add(next.id);
    }
  }, [answers, room.voices, files, player, aloud, status]);

  return {
    status,
    speaking: status === 'playing',
    blocked: status === 'blocked',
    /** Who is heard right now. */
    now: status === 'playing' ? (speaker ?? null) : null,
    /** Somebody can read answers aloud here at all. */
    possible: player !== null,
    device: !files,
    aloud,
    setAloud(next) {
      setOn(next);
      if (!next) player?.stop();
    },
    speed,
    setSpeed,
    /** The person takes their turn. */
    stop() {
      answers.forEach(({ id }) => past.current.add(id));
      player?.stop();
    },
    /** Plays an answer again from the start. */
    play(turn) {
      if (!player) return;
      player.stop();
      speaking.current = turn.id;
      setSpeaker(turn.participant);
      player.begin(turn.id);
      piecesOf(turn, room.voices[turn.id], files).forEach(({ index, item }) => player.add(turn.id, index, item));
      player.finish(turn.id);
    },
    resume: () => player?.resume(),
    unlock: () => player?.unlock(),
  };
}
