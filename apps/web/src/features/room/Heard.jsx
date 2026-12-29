import { useEffect, useState } from 'react';
import { SpinnerIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import messages from '../../messages/room.en.json';
import { DeviceCard } from './DeviceCard.jsx';

const { heard } = messages.solo;

/** True once something has taken longer than it should (DUO-11). `key` starts the wait again. @param {boolean} on @param {number} after */
export function useSlow(on, after) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!on) return undefined;
    const timer = setTimeout(() => setSlow(true), after);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [on, after]);
  return slow;
}

/** The server is listening to the recording. */
export function Hearing() {
  const slow = useSlow(true, 20_000);
  return (
    <div role="status" className="enter-page flex w-full max-w-narrow flex-col items-start gap-3">
      <h2 className="display flex items-center gap-3 text-24">
        <SpinnerIcon className="spin-slow size-5" />
        {heard.title}
      </h2>
      <p className="text-16 text-muted">{slow ? heard.slow : heard.text}</p>
    </div>
  );
}

/** Nothing was heard, or the server could not do it. Either way nobody has to guess what to do next. */
export function NotHeard({ turn, busy, onRetry, onAgain, onWrite }) {
  const nothing = turn.error_code === 'NO_SPEECH_DETECTED';
  return (
    <DeviceCard
      title={nothing ? heard.nothing : heard.failed}
      text={nothing ? heard.nothingText : heard.failedText}
      actions={
        <>
          {turn.retryable && (
            <Button loading={busy} onClick={onRetry}>
              {heard.retry}
            </Button>
          )}
          {onAgain && (
            <Button variant={turn.retryable ? 'secondary' : 'primary'} onClick={onAgain}>
              {heard.again}
            </Button>
          )}
          <Button variant="ghost" onClick={onWrite}>
            {messages.device.write}
          </Button>
        </>
      }
    />
  );
}
