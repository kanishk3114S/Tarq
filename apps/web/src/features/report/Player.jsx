import { AlertIcon, PauseIcon, PlayIcon } from '../../components/icons.jsx';
import { Button, IconButton } from '../../components/ui/Button.jsx';
import { SegmentedControl } from '../../components/ui/choices.jsx';
import { cx } from '../../lib/cx.js';
import { clock } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { useSpace } from '../room/useSpace.js';

const { player, replay } = messages;
const STEP = 10;
const SPEEDS = [0.75, 1, 1.5, 2];

/** Play, jump and speed, with every note marked on the line of time (PRD 29.4). */
export function Player({ sound, notes }) {
  useSpace(sound.toggle);
  const { time, length, playing, failed, speed, seek } = sound;
  // Speech recognition can place words after the end of the sound. Those have no place on this line.
  const marks = notes.filter(({ seconds }) => seconds <= length);
  return (
    <section
      aria-label={replay.listen}
      className="glass sticky top-3 z-sticky rounded-panel border border-rim p-4 shadow-float sm:p-5"
    >
      {sound.element}
      <div className="flex items-center gap-3">
        <IconButton
          label={playing ? player.pause : player.play}
          onClick={sound.toggle}
          className="border border-line-strong text-text"
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </IconButton>
        <div className="relative min-w-0 grow">
          <input
            type="range"
            min={0}
            max={length}
            step={0.1}
            value={Math.min(time, length)}
            style={{ '--fill': length ? time / length : 0 }}
            aria-label={player.seek}
            aria-valuetext={`${clock(time)} / ${clock(length)}`}
            className="slider h-touch w-full"
            onChange={(event) => seek(Number(event.target.value))}
          />
          <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-1 h-2">
            {marks.map(({ number, kind, seconds }) => (
              <span
                key={number}
                className={cx(
                  'absolute size-2 -translate-x-1/2 rotate-45 border',
                  kind === 'strong' ? 'border-good' : 'border-warn',
                )}
                style={{ left: `${(seconds / length) * 100}%` }}
              />
            ))}
          </span>
        </div>
        <span className="tabular shrink-0 text-14 text-muted">
          {clock(time)} / {clock(length)}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="flex gap-2">
          <Button variant="ghost" aria-label={player.back} className="-ml-4 tabular" onClick={() => seek(time - STEP)}>
            -{STEP}
          </Button>
          <Button variant="ghost" aria-label={player.forward} className="tabular" onClick={() => seek(time + STEP)}>
            +{STEP}
          </Button>
        </div>
        <SegmentedControl
          hideLabel
          label={player.speed}
          value={String(speed)}
          onChange={(value) => sound.setSpeed(Number(value))}
          options={SPEEDS.map((value) => ({ value: String(value), label: `${value}×` }))}
        />
      </div>
      {failed && (
        <p role="alert" className="mt-2 flex items-center gap-2 text-14 text-bad">
          <AlertIcon className="size-4" />
          {player.failed}
        </p>
      )}
    </section>
  );
}
