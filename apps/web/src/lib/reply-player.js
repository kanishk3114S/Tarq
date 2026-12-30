import { encodeWav } from './wav.js';

/** How long to wait for a sentence that has not come while a later one has (TTS-05). */
const MISSING_MS = 1500;

/**
 * A sound file, played by the browser itself, so another speed does not change the voice. Two elements take turns: while
 * one plays, the other already loads the next sentence.
 */
export function createFileVoice(make = () => new Audio()) {
  const pair = [make(), make()];
  let turn = 0;
  let active = null;
  pair.forEach((element) => {
    element.preload = 'auto';
  });
  return {
    /** @param {{url: string}} item */
    prepare(item) {
      const other = pair[turn];
      if (other !== active && other.dataset.url !== item.url) {
        other.dataset.url = item.url;
        other.src = item.url;
      }
    },
    /** @param {{url: string}} item @param {{speed: number, volume: number, onEnd: () => void, onError: () => void, onBlocked: () => void}} how */
    play(item, { speed, volume, onEnd, onError, onBlocked }) {
      this.prepare(item);
      const element = pair[turn];
      active = element;
      turn = 1 - turn;
      element.onended = onEnd;
      element.onerror = onError;
      element.playbackRate = speed;
      element.volume = volume;
      element
        .play()
        .catch((error) => (error.name === 'NotAllowedError' ? onBlocked() : error.name !== 'AbortError' && onError()));
    },
    change: ({ speed, volume }) => {
      if (!active) return;
      active.playbackRate = speed;
      active.volume = volume;
    },
    stop() {
      pair.forEach((element) => {
        element.onended = element.onerror = null;
        element.pause();
      });
      active = null;
    },
    /** On phones an element may only play later if it was started from a tap once (DUO-15). */
    unlock: () =>
      pair.forEach((element) => {
        if (element === active || element.dataset.url) return;
        element.src = URL.createObjectURL(encodeWav([new Float32Array(160)], 16_000));
        element.play().catch(() => {});
      }),
  };
}

/** Hinglish is written in Latin letters, so where a device has no Indian voice an English one can still read it. */
const LANGUAGES = {
  en: ['en-IN', 'en-GB', 'en-US', 'en'],
  hi: ['hi-IN', 'hi'],
  'hi-Latn': ['hi-IN', 'en-IN', 'hi', 'en-GB', 'en-US', 'en'],
};
/** What systems call their better voices. */
const BETTER = /natural|neural|premium|enhanced/i;

/**
 * Voices that live on this device, the best first. Voices from the internet are left out: they would send the words away.
 * @param {string} language @param {SpeechSynthesisVoice[]} [voices]
 */
export function deviceVoicesFor(language, voices = globalThis.speechSynthesis?.getVoices() ?? []) {
  const here = voices.filter(({ localService }) => localService);
  for (const wanted of LANGUAGES[language] ?? []) {
    const found = here.filter(({ lang }) => lang.replace('_', '-').startsWith(wanted));
    if (found.length) return found.sort((a, b) => Number(BETTER.test(b.name)) - Number(BETTER.test(a.name)));
  }
  return [];
}

/** Two speakers sound different even where a device has one voice for a language (GROUP-10). */
const SECOND_PITCH = 0.7;

/** Some browsers hold a voice back and say nothing about it. After this long without a sound, somebody has to tap. */
const SILENT_MS = 4000;
const LOOK_MS = 500;

/** Signs that shape a text on a screen and that a voice would read out. @param {string} text */
const readable = (text) => text.replace(/[*_#`~|<>]+/g, ' ').trim();

/**
 * Phones let a page speak later only if it spoke from a tap once (DUO-15). Call it in the tap itself. It says nothing.
 */
export function unlockDeviceVoice(synthesis = globalThis.speechSynthesis) {
  if (!synthesis || synthesis.speaking || synthesis.pending) return;
  const nothing = new SpeechSynthesisUtterance('');
  nothing.volume = 0;
  synthesis.speak(nothing);
}

/**
 * Debates started on this page, whose room has not been shown yet. Their opening can be complete before the room has its
 * first look, and it is new all the same: it was asked for a moment ago.
 */
const startedHere = new Set();
export const markStarted = (id) => void startedHere.add(id);
export const wasStartedHere = (id) => startedHere.has(id);
export const forgetStarted = (id) => void startedHere.delete(id);

/**
 * The voice of the phone or computer itself. Costs nothing and needs no connection. `item.second` is for the second
 * speaker of a discussion.
 * @param {SpeechSynthesisVoice[]} voices
 */
export function createDeviceVoice(voices, synthesis = globalThis.speechSynthesis) {
  /** What is being said. Kept here, because Chrome forgets an utterance nobody holds and then never says that it ended. */
  let current = null;
  const release = () => {
    clearInterval(current?.watch);
    current = null;
  };
  return {
    prepare() {},
    /** @param {{text: string, second?: boolean}} item @param {any} how */
    play(item, { speed, volume, onEnd, onError, onBlocked }) {
      release();
      const text = readable(item.text);
      if (!/[\p{L}\p{N}]/u.test(text)) {
        onEnd();
        return;
      }
      const words = new SpeechSynthesisUtterance(text);
      const voice = (item.second && voices[1]) || voices[0];
      words.voice = voice;
      words.lang = voice.lang;
      if (item.second && !voices[1]) words.pitch = SECOND_PITCH;
      words.rate = speed;
      words.volume = volume;
      const mine = { words, watch: undefined, started: false, quiet: 0 };
      /** Only the sentence of now may move things on, and only once. */
      const settle = (then) => {
        if (current !== mine) return;
        release();
        then();
      };
      words.onstart = () => {
        mine.started = true;
      };
      // Some browsers list voices and cannot speak. They say at once that it is over, and it never began.
      words.onend = () => settle(mine.started ? onEnd : onBlocked);
      words.onerror = ({ error }) => settle(error === 'not-allowed' ? onBlocked : onError);
      let waited = 0;
      mine.watch = setInterval(() => {
        waited += LOOK_MS;
        if (!mine.started) {
          if (waited < SILENT_MS) return;
          settle(() => {
            synthesis.cancel();
            onBlocked();
          });
          return;
        }
        // Over without a word about it. Seen twice, because there is a gap before a voice reports itself.
        mine.quiet = synthesis.speaking ? 0 : mine.quiet + 1;
        if (mine.quiet > 1) settle(onEnd);
      }, LOOK_MS);
      current = mine;
      synthesis.speak(words);
    },
    change() {},
    stop() {
      release();
      synthesis.cancel();
    },
    unlock: () => unlockDeviceVoice(synthesis),
  };
}

/**
 * Says an answer sentence by sentence, in order, while it is still being written (DUO-09, TTS-05). A sentence that is
 * missing or broken is passed over: the words are on the screen in any case.
 * @param {{voice: ReturnType<typeof createFileVoice>, onChange: (status: 'idle' | 'waiting' | 'playing' | 'blocked') => void, onDone?: (turnId: string) => void}} options
 */
export function createReplyPlayer({ voice, onChange, onDone = () => {} }) {
  let turnId = null;
  let items = new Map();
  let next = 0;
  let complete = false;
  let status = 'idle';
  let how = { speed: 1, volume: 1 };
  let timer = 0;
  const set = (value) => {
    if (value !== status) onChange((status = value));
  };
  const reset = (id) => {
    clearTimeout(timer);
    voice.stop();
    turnId = id;
    items = new Map();
    next = 0;
    complete = false;
  };
  function step() {
    clearTimeout(timer);
    if (turnId === null || status === 'playing' || status === 'blocked') return;
    const item = items.get(next);
    if (!item) {
      const later = Array.from(items.keys()).some((index) => index > next);
      if (later) {
        const skip = () => {
          next = Math.min(...Array.from(items.keys()).filter((index) => index > next));
          step();
        };
        if (complete) skip();
        else timer = setTimeout(skip, MISSING_MS);
        return;
      }
      if (!complete) {
        set('waiting');
        return;
      }
      const finished = turnId;
      reset(null);
      set('idle');
      onDone(finished);
      return;
    }
    const mine = turnId;
    const over = () => {
      if (turnId !== mine) return;
      next += 1;
      status = 'waiting';
      step();
      if (status === 'waiting') onChange(status);
    };
    set('playing');
    voice.play(item, {
      ...how,
      onEnd: over,
      onError: over,
      onBlocked: () => {
        if (turnId === mine) set('blocked');
      },
    });
    const following = items.get(next + 1);
    if (following) voice.prepare(following);
  }
  return {
    getStatus: () => status,
    /** Another answer begins. The one before stops. @param {string} id */
    begin(id) {
      if (turnId === id) return;
      reset(id);
      status = 'waiting';
      onChange(status);
    },
    /** @param {string} id @param {number} index @param {{url?: string, text?: string}} item */
    add(id, index, item) {
      if (id !== turnId || items.has(index)) return;
      items.set(index, item);
      if (status === 'playing' && index === next + 1) voice.prepare(item);
      step();
    },
    /** Nothing more comes for this answer. @param {string} id */
    finish(id) {
      if (id !== turnId) return;
      complete = true;
      step();
    },
    /** The person takes their turn (DUO-12). */
    stop() {
      reset(null);
      set('idle');
    },
    /** From a tap, after the browser did not allow sound. */
    resume() {
      if (status !== 'blocked') return;
      status = 'waiting';
      step();
    },
    unlock: () => voice.unlock(),
    /** @param {{speed: number, volume: number}} changes */
    change(changes) {
      how = changes;
      voice.change(how);
    },
  };
}
