import { useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { clock } from '../../lib/format.js';
import { AlertIcon, MicIcon, MicOffIcon, PauseIcon, PlayIcon, SpinnerIcon, StopIcon } from '../icons.jsx';
import { IconButton } from '../ui/Button.jsx';

/** Measured levels from 0 to 1, newest last. It draws what it is given and never moves on its own. */
export function Waveform({ levels, tone = 'text', className }) {
  const tones = { text: 'bg-text', for: 'bg-for', against: 'bg-against' };
  return (
    <div aria-hidden="true" className={cx('flex h-12 items-center gap-1 overflow-hidden', className)}>
      {levels.map((level, index) => (
        <span
          key={index}
          className={cx('h-full min-w-1 max-w-1 grow', tones[tone])}
          style={{ transform: `scaleY(${Math.max(0.06, Math.min(1, level))})` }}
        />
      ))}
    </div>
  );
}

const MIC = {
  ready: { Icon: MicIcon, look: 'bg-text text-canvas hover:bg-muted' },
  requesting: { Icon: SpinnerIcon, look: 'border-2 border-text text-text', busy: true },
  recording: { Icon: StopIcon, look: 'bg-bad text-canvas hover:bg-text' },
  paused: { Icon: MicIcon, look: 'border-2 border-bad text-bad hover:bg-raised' },
  processing: { Icon: SpinnerIcon, look: 'bg-raised text-muted', busy: true },
  unavailable: { Icon: MicOffIcon, look: 'border-2 border-line-strong text-muted hover:border-text hover:text-text' },
};

/** A press shorter than this is a tap: it starts, and another one finishes. Longer is holding, and letting go finishes. */
const TAP_MS = 600;

/**
 * The one round control in TARQ, with exactly six looks (ROOM-02). The label is always visible. When the mic is
 * unavailable the button still works, so the page can explain why and offer text.
 * @param {{state: keyof typeof MIC, label: string, onClick: () => void,
 *   hold?: {start: () => void, end: () => void, tapped: string}}} props
 *   With `hold` it records for as long as it is held down (ROOM-03). A quick tap records too, until it is tapped again,
 *   and then says `tapped`. A keyboard still switches it on and off.
 */
export function MicButton({ state, label, onClick, hold }) {
  const { Icon, look, busy } = MIC[state];
  const pressedAt = useRef(0);
  const [tapped, setTapped] = useState(false);
  const shown = hold && tapped && state === 'recording' ? hold.tapped : label;
  const press = (event) => {
    if (busy) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setTapped(false);
    // Already recording: this press finishes it. Starting again here would throw away what was said.
    pressedAt.current = state === 'recording' ? 0 : performance.now();
    if (state === 'recording') hold.end();
    else hold.start();
  };
  // Heard also while the browser still asks for the microphone, which is when a tap ends.
  const release = () => {
    if (!pressedAt.current) return;
    if (state === 'recording' && performance.now() - pressedAt.current >= TAP_MS) hold.end();
    else setTapped(true);
    pressedAt.current = 0;
  };
  return (
    <div className="inline-flex flex-col items-center gap-3">
      <button
        type="button"
        aria-label={shown}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        // With `hold` the finger already did it. A click without a pointer comes from the keyboard.
        onClick={busy ? undefined : (event) => (!hold || event.detail === 0) && onClick()}
        {...(hold && {
          onPointerDown: press,
          onPointerUp: release,
          onPointerCancel: release,
          onContextMenu: (event) => event.preventDefault(),
        })}
        className={cx(
          'motion-press inline-flex size-mic items-center justify-center rounded-full active:scale-98',
          look,
          busy && 'cursor-progress',
        )}
      >
        <Icon className={cx('size-8', busy && 'spin-slow')} />
      </button>
      <span role="status" className="text-14 font-medium">
        {shown}
      </span>
    </div>
  );
}

/**
 * @param {{src: string, title: string, messages: {play: string, pause: string, seek: string, failed: string}, length?: number}} props
 *   `length` in seconds, for a fresh recording: the browser does not write the length into those.
 */
export function AudioPlayer({ src, title, messages, length: known = 0 }) {
  const audio = useRef(/** @type {HTMLAudioElement | null} */ (null));
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const [time, setTime] = useState(0);
  const [length, setLength] = useState(known);
  const toggle = () => (playing ? audio.current?.pause() : audio.current?.play().catch(() => setFailed(true)));
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-1">
      {/* eslint-disable-next-line jsx-a11y/media-has-caption -- the transcript is always shown beside the player (A11Y-03) */}
      <audio
        ref={audio}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
        onLoadedMetadata={(event) => {
          setFailed(false);
          if (Number.isFinite(event.currentTarget.duration)) setLength(event.currentTarget.duration);
        }}
        onError={() => setFailed(true)}
      />
      {failed ? (
        <p role="alert" className="flex min-h-touch items-center gap-2 text-14 text-bad">
          <AlertIcon className="size-4" />
          {messages.failed}
        </p>
      ) : (
        <div className="flex items-center gap-3">
          <IconButton
            label={playing ? messages.pause : messages.play}
            onClick={toggle}
            className="border border-line-strong text-text"
          >
            {playing ? <PauseIcon /> : <PlayIcon />}
          </IconButton>
          <input
            type="range"
            min={0}
            max={Number.isFinite(length) ? length : 0}
            step={0.1}
            value={time}
            aria-label={messages.seek}
            aria-valuetext={`${clock(time)} / ${clock(length)}`}
            className="slider h-touch min-w-0 grow"
            onChange={(event) => {
              const next = Number(event.target.value);
              setTime(next);
              if (audio.current) audio.current.currentTime = next;
            }}
          />
          <span className="tabular shrink-0 text-14 text-muted">
            {clock(time)} / {clock(length)}
          </span>
        </div>
      )}
    </div>
  );
}
