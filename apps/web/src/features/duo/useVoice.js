import { useEffect, useMemo, useRef, useState } from 'react';
import { createDeviceVoice, createFileVoice, createReplyPlayer, deviceVoiceFor } from '../../lib/reply-player.js';
import { useSettings } from '../settings/useSettings.js';

/** Voices of this device. Some browsers load them late. */
function useDeviceVoice(language, wanted) {
  const [voice, setVoice] = useState(/** @type {SpeechSynthesisVoice | null} */ (null));
  useEffect(() => {
    if (!wanted || !globalThis.speechSynthesis) return undefined;
    const look = () => setVoice(deviceVoiceFor(language));
    look();
    speechSynthesis.addEventListener?.('voiceschanged', look);
    return () => speechSynthesis.removeEventListener?.('voiceschanged', look);
  }, [language, wanted]);
  return voice;
}

/** What can be said of an answer: files the server made, or its sentences for the voice of this device. */
const piecesOf = (turn, live, files) => {
  if (files) return turn.audio.map(({ index, url }) => ({ index, item: { url } }));
  const sentences = Object.entries(live?.sentences ?? {});
  if (sentences.length) return sentences.map(([index, text]) => ({ index: Number(index), item: { text } }));
  return turn.content && turn.state !== 'generating_response' ? [{ index: 0, item: { text: turn.content } }] : [];
};
const isComplete = (turn, files) =>
  files ? !['none', 'pending'].includes(turn.audio_status) : turn.state !== 'generating_response';

/**
 * The opponent's voice (DUO-09, DUO-12, DUO-15). Answers that arrive while the person is here play by themselves. After a
 * reload nothing starts on its own.
 * @param {any} room
 */
export function useVoice(room) {
  const { debate, turns, live } = room.data;
  const { data: settings } = useSettings();
  const files = live?.voice_available ?? false;
  const deviceVoice = useDeviceVoice(debate.language, !files);
  const [on, setOn] = useState(/** @type {boolean | null} */ (null));
  const [speed, setSpeed] = useState(debate.config.speed ?? 1);
  const [status, setStatus] = useState(/** @type {'idle' | 'waiting' | 'playing' | 'blocked'} */ ('idle'));
  // The voice of the device is only a stand-in, so it speaks when somebody asks for it.
  const aloud = on ?? (files && (settings?.audio.autoplay ?? false));
  const volume = settings?.audio.volume ?? 1;
  const player = useMemo(() => {
    if (!files && !deviceVoice) return null;
    return createReplyPlayer({
      voice: files ? createFileVoice() : createDeviceVoice(deviceVoice),
      onChange: setStatus,
    });
  }, [files, deviceVoice]);
  useEffect(() => () => player?.stop(), [player]);
  useEffect(() => player?.change({ speed, volume }), [player, speed, volume]);

  const answer = turns.findLast(({ participant, state }) => participant === 'opponent' && state !== 'cancelled');
  /** Answers that began while this page was open, and the words they had when their voice began. */
  const fresh = useRef(new Set());
  const skipped = useRef(new Set());
  const said = answer && room.voices[answer.id];
  useEffect(() => {
    if (!answer) return;
    if (answer.state === 'generating_response') fresh.current.add(answer.id);
    if (!player || !aloud || !fresh.current.has(answer.id) || skipped.current.has(answer.id)) return;
    player.begin(answer.id);
    piecesOf(answer, said, files).forEach(({ index, item }) => player.add(answer.id, index, item));
    if (isComplete(answer, files) || answer.state === 'failed') {
      player.finish(answer.id);
      skipped.current.add(answer.id);
    }
  }, [answer, said, files, player, aloud]);

  return {
    status,
    speaking: status === 'playing',
    blocked: status === 'blocked',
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
      if (answer) skipped.current.add(answer.id);
      player?.stop();
    },
    /** Plays an answer again from the start. */
    play(turn) {
      if (!player) return;
      player.stop();
      player.begin(turn.id);
      piecesOf(turn, room.voices[turn.id], files).forEach(({ index, item }) => player.add(turn.id, index, item));
      player.finish(turn.id);
    },
    resume: () => player?.resume(),
    unlock: () => player?.unlock(),
  };
}
