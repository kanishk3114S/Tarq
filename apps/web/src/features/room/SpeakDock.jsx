import { PauseIcon } from '../../components/icons.jsx';
import { MicButton } from '../../components/debate/voice.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { fill } from '../../lib/format.js';
import { useSettings } from '../settings/useSettings.js';
import messages from '../../messages/room.en.json';
import { useSpace } from './useSpace.js';

const { mic } = messages;

const LOOKS = {
  idle: 'ready',
  finished: 'ready',
  requesting: 'requesting',
  working: 'processing',
  recording: 'recording',
  paused: 'paused',
};

/**
 * The controls at the bottom, the same in every mode: the microphone in the middle, pause on one side and writing on the
 * other. What cannot be taken back is never here (ROOM-04).
 * @param {{take: any, onStart: () => void, onStop: () => void, onPause?: () => void, pausesLeft?: number, onWrite?: () => void,
 *   off?: string, tapOnly?: boolean}} props `off` says why nobody can speak right now. `tapOnly` is for a long speech, which
 *   nobody should have to hold a button for.
 */
export function SpeakDock({ take, onStart, onStop, onPause, pausesLeft = 0, onWrite, off, tapOnly = false }) {
  const { data: settings } = useSettings();
  const hold = settings?.accessibility.talk === 'hold' && !tapOnly;
  const look = off ? 'unavailable' : LOOKS[take.phase];
  const press = () => {
    if (off) return;
    if (take.phase === 'recording') onStop();
    else onStart();
  };
  useSpace(['requesting', 'working'].includes(take.phase) || off ? null : press);
  // A turn in a live talk goes as soon as it is finished, so the button says that. A long speech is looked at first.
  const plain = look === 'recording' && !tapOnly ? mic.recordingSend : mic[look];
  const label = off ?? (hold && ['ready', 'recording'].includes(look) ? mic[`${look}Hold`] : plain);
  const canPause = onPause && take.phase === 'recording';
  return (
    <div className="mx-auto grid w-full max-w-measure grid-cols-[1fr_auto_1fr] items-start gap-3 pb-2 pt-1">
      <div className="flex min-h-mic flex-col items-start justify-center gap-1">
        {canPause && (
          <>
            <Button variant="secondary" disabled={pausesLeft < 1} onClick={onPause}>
              <PauseIcon className="size-4" />
              {mic.pause}
            </Button>
            <span className="text-12 text-muted">
              {pausesLeft > 1 ? fill(mic.pausesLeft, { count: pausesLeft }) : pausesLeft ? mic.pauseLeft : mic.noPauses}
            </span>
          </>
        )}
      </div>
      <MicButton
        state={/** @type {any} */ (look)}
        label={label}
        onClick={press}
        hold={
          hold && !off
            ? { start: onStart, end: () => take.phase === 'recording' && onStop(), tapped: mic.recordingSend }
            : undefined
        }
      />
      <div className="flex min-h-mic flex-col items-end justify-center gap-2">
        {onWrite && take.phase !== 'recording' && (
          <Button variant="ghost" className="-mr-3" onClick={onWrite}>
            {mic.write}
          </Button>
        )}
        <p className="hidden text-12 text-muted md:block">
          <kbd className="tabular rounded-check border border-line-strong px-2 py-1 text-text">{mic.space}</kbd>{' '}
          {mic.spaceDoes}
        </p>
      </div>
    </div>
  );
}
