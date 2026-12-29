import { chosenMicrophone } from './microphones.js';

/** VOICE-01: in this order, and the browser's own choice when it knows none of them. */
const TYPES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
const SLICE_MS = 1000;
const TICK_MS = 200;
const SILENT_AFTER_MS = 5000;
const SILENT_BELOW = 0.012;
/** The browser hands over sound every second. After this long without any, something has taken the microphone. */
const LOST_AFTER_MS = 4000;
const WISHES = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };

export const canRecord = () =>
  typeof MediaRecorder !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function';
export const pickType = (recorder = MediaRecorder) => TYPES.find((type) => recorder.isTypeSupported(type)) ?? '';

/** Why there is no microphone (PRD 29.3). @param {any} error @returns {'denied' | 'missing' | 'busy'} */
export function problemOf(error) {
  if (['NotAllowedError', 'SecurityError'].includes(error?.name)) return 'denied';
  if (['NotFoundError', 'OverconstrainedError'].includes(error?.name)) return 'missing';
  return 'busy';
}
/** `ideal`: a chosen microphone that is unplugged today gives way to the usual one. */
export const openMicrophone = () => {
  const chosen = chosenMicrophone();
  const audio = chosen ? { ...WISHES, deviceId: { ideal: chosen } } : WISHES;
  return navigator.mediaDevices.getUserMedia({ audio });
};

/** Measures how loud a stream is, from 0 to 1. @param {MediaStream} stream */
export function createMeter(stream) {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  void context.resume().catch(() => {});
  return {
    level() {
      analyser.getFloatTimeDomainData(samples);
      const power = samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length;
      // Speech is quiet as a number. The root of the root spreads it over the whole height.
      return Math.min(1, Math.sqrt(power) * 4);
    },
    close: () => void context.close().catch(() => {}),
  };
}

export const IDLE = Object.freeze({
  phase: 'idle',
  elapsed_ms: 0,
  silent: false,
  problem: null,
  interrupted: false,
  pauses: 0,
  paused_ms: 0,
});

/**
 * Records one take. The microphone is only open while it records (VOICE-05), so every pause ends a part and going on
 * starts another. Each second of sound is saved on the device before anything else happens to it.
 * @param {{store: ReturnType<typeof import('./local-audio.js').createLocalAudio>, take: import('./local-audio.js').Take,
 *   limits: {stop_ms: number, pauses?: number, paused_ms?: number}, onChange: (state: typeof IDLE) => void,
 *   open?: () => Promise<MediaStream>, meterFor?: typeof createMeter, now?: () => number}} options
 */
export function createRecorder({
  store,
  take,
  limits,
  onChange,
  open = openMicrophone,
  meterFor = createMeter,
  now = () => performance.now(),
}) {
  let state = { ...IDLE, elapsed_ms: take.elapsed_ms };
  let types = take.types;
  let current = null;
  let writing = Promise.resolve();
  let closed = false;
  let pausedAt = 0;
  let pausedBefore = 0;
  let clock = 0;
  const set = (changes) => {
    state = { ...state, ...changes };
    if (!closed) onChange(state);
  };

  function release() {
    clearInterval(clock);
    if (!current) return;
    current.stream.getTracks().forEach((track) => track.stop());
    current.meter?.close();
  }
  /** Ends the part that is running, waits for its last sound and lets the microphone go. */
  async function endPart(upTo = now()) {
    if (!current) return;
    const { recorder, startedAt, before, over } = current;
    const elapsed = before + Math.max(0, upTo - startedAt);
    if (recorder.state !== 'inactive') recorder.stop();
    release();
    await over;
    await writing;
    current = null;
    await store.change(take.id, { elapsed_ms: elapsed });
    state = { ...state, elapsed_ms: elapsed, silent: false };
  }

  function tick() {
    if (state.phase === 'paused') {
      const paused = pausedBefore + now() - pausedAt;
      set({ paused_ms: paused });
      if (limits.paused_ms && paused >= limits.paused_ms) void api.stop();
      return;
    }
    if (state.phase !== 'recording' || !current) return;
    const time = now();
    const elapsed = current.before + time - current.startedAt;
    if (current.meter && current.meter.level() > SILENT_BELOW) current.heardAt = time;
    set({ elapsed_ms: elapsed, silent: current.meter !== null && time - current.heardAt > SILENT_AFTER_MS });
    if (elapsed >= limits.stop_ms) void api.stop();
    else if (time - current.savedAt > LOST_AFTER_MS && document.visibilityState === 'visible') void interrupt();
  }
  /** ROOM-05: a call or another app took the microphone. What was said until then is safe. */
  async function interrupt() {
    if (state.phase !== 'recording') return;
    set({ phase: 'working' });
    await endPart(current.savedAt);
    set({ phase: 'paused', interrupted: true });
  }

  const api = {
    getState: () => state,
    /** How loud it is right now. */
    level: () => (state.phase === 'recording' ? (current?.meter?.level() ?? 0) : 0),
    /** Begin, or go on after a pause. */
    async start() {
      if (!['idle', 'paused', 'finished'].includes(state.phase)) return;
      const wasPaused = state.phase === 'paused' && !state.interrupted;
      clearInterval(clock);
      if (wasPaused) pausedBefore += now() - pausedAt;
      set({ phase: 'requesting', problem: null, interrupted: false });
      let stream;
      let recorder;
      try {
        stream = await open();
        if (closed) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const type = pickType();
        recorder = new MediaRecorder(stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 32_000 });
      } catch (error) {
        stream?.getTracks().forEach((track) => track.stop());
        set({ phase: take.types.length || types.length ? 'paused' : 'idle', problem: problemOf(error) });
        pausedAt = now();
        return;
      }
      let meter = null;
      try {
        meter = meterFor(stream);
      } catch {
        // Without a meter there is no waveform and no warning about silence. The recording itself is not affected.
      }
      const part = types.length;
      types = [...types, (recorder.mimeType || 'audio/webm').split(';')[0]];
      let index = 0;
      const startedAt = now();
      const over = new Promise((resolve) => {
        recorder.onstop = () => resolve(undefined);
      });
      current = {
        recorder,
        stream,
        meter,
        startedAt,
        before: state.elapsed_ms,
        savedAt: startedAt,
        heardAt: startedAt,
        over,
      };
      const mine = current;
      await store.change(take.id, { types });
      recorder.ondataavailable = ({ data }) => {
        if (!data.size) return;
        mine.savedAt = now();
        const at = index;
        index += 1;
        const elapsed = mine.before + mine.savedAt - mine.startedAt;
        writing = writing
          .then(() => store.add(take.id, part, at, data))
          .then(() => store.change(take.id, { elapsed_ms: elapsed }))
          .then(
            () => {},
            () => set({ problem: 'full' }),
          );
      };
      stream.getTracks().forEach((track) => track.addEventListener('ended', () => void interrupt(), { once: true }));
      recorder.start(SLICE_MS);
      clock = setInterval(tick, TICK_MS);
      set({ phase: 'recording' });
    },
    async pause() {
      if (state.phase !== 'recording') return;
      set({ phase: 'working' });
      await endPart();
      pausedAt = now();
      set({ phase: 'paused', pauses: state.pauses + 1 });
      clock = setInterval(tick, TICK_MS);
    },
    /** Ends the take and keeps everything. */
    async stop() {
      if (!['recording', 'paused'].includes(state.phase)) return;
      clearInterval(clock);
      set({ phase: 'working' });
      await endPart();
      await store.change(take.id, { finished: true });
      set({ phase: 'finished', interrupted: false });
    },
    /** The room is closing. What was recorded stays on the device. */
    async close() {
      closed = true;
      clearInterval(clock);
      await endPart();
    },
  };
  return api;
}
