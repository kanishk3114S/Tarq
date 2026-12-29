import { canRecord } from '../../lib/recorder.js';
import { Sending } from '../solo/Recording.jsx';
import { MicrophoneProblem, SavedCard } from './DeviceCard.jsx';
import { MicCheck } from './MicCheck.jsx';

/**
 * What the microphone or a recording on this device needs from the person before a live debate goes on, or null.
 * @param {{talk: ReturnType<typeof import('./useTalk.js').useTalk>, side: string, writing: boolean, checked: boolean,
 *   waiting: boolean, onChecked: () => void, onSpeak: () => void, onWrite: () => void, onUse: () => void}} options
 */
export function takeCard({ talk, side, writing, checked, waiting, onChecked, onSpeak, onWrite, onUse }) {
  const { take, recording, resend } = talk;
  const { saved, sending } = take;
  if (sending.busy || sending.error) return <Sending sending={sending} onCancel={take.cancel} onRetry={resend} />;
  if (saved && saved.turn_id === null)
    return (
      <SavedCard
        seconds={saved.elapsed_ms / 1000}
        onUse={() => {
          onUse();
          take.useSaved();
        }}
        onDrop={() => void take.drop()}
      />
    );
  if (['denied', 'missing', 'busy'].includes(take.problem) && !writing)
    return <MicrophoneProblem problem={take.problem} onRetry={onSpeak} onWrite={onWrite} />;
  if (take.interrupted)
    return (
      <SavedCard
        interrupted
        seconds={take.elapsed_ms / 1000}
        onGoOn={() => void take.goOn()}
        onUse={() => void take.stop()}
        onDrop={() => void take.drop()}
      />
    );
  if (recording || writing) return null;
  if (!canRecord()) return <MicrophoneProblem problem="unsupported" onRetry={() => {}} onWrite={onWrite} />;
  if (!checked && !waiting) return <MicCheck side={side} onDone={onChecked} onWrite={onWrite} />;
  return null;
}
