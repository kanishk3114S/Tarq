import { AlertIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { clock, fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';

const { device } = messages;

/** Which steps to show. @param {string} agent */
export const browserOf = (agent) => {
  if (/firefox|fxios/i.test(agent)) return 'firefox';
  if (/safari/i.test(agent) && !/chrome|chromium|crios|edg/i.test(agent)) return 'safari';
  return 'chrome';
};

/** Something about the microphone, in words, with a way on (PRD 29.3). */
export function DeviceCard({ title, text, children, actions }) {
  return (
    <div
      role="alert"
      className="panel rim enter-page flex w-full max-w-measure flex-col items-start gap-3 p-5 text-start sm:p-6"
    >
      <h2 className="display flex items-center gap-2 text-20">
        <AlertIcon className="size-5 shrink-0 text-warn" />
        {title}
      </h2>
      {text && <p className="text-16 text-muted">{text}</p>}
      {children}
      {actions && <div className="mt-2 flex flex-wrap gap-3">{actions}</div>}
    </div>
  );
}

/**
 * There is no microphone to use.
 * @param {{problem: 'denied' | 'missing' | 'busy' | 'unsupported', onRetry: () => void, onWrite?: () => void}} props
 */
export function MicrophoneProblem({ problem, onRetry, onWrite }) {
  const { title, text, steps } = /** @type {any} */ (device[problem]);
  return (
    <DeviceCard
      title={title}
      text={text}
      actions={
        <>
          {problem !== 'unsupported' && <Button onClick={onRetry}>{device.retry}</Button>}
          {onWrite && (
            <Button variant={problem === 'unsupported' ? 'primary' : 'secondary'} onClick={onWrite}>
              {device.write}
            </Button>
          )}
        </>
      }
    >
      {steps && (
        <ol className="flex list-inside list-decimal flex-col gap-1 text-16">
          {steps[browserOf(navigator.userAgent)].map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
    </DeviceCard>
  );
}

/** A recording from before a crash, or one a phone call cut off (SOLO-04, ROOM-05). */
export function SavedCard({ seconds, interrupted = false, onGoOn, onUse, onDrop }) {
  return (
    <DeviceCard
      title={interrupted ? fill(device.interrupted, { time: clock(seconds) }) : device.saved}
      text={interrupted ? null : fill(device.savedText, { time: clock(seconds) })}
      actions={
        <>
          {onGoOn && <Button onClick={onGoOn}>{device.goOn}</Button>}
          <Button variant={onGoOn ? 'secondary' : 'primary'} onClick={onUse}>
            {device.use}
          </Button>
          <Button variant="ghost" onClick={onDrop}>
            {interrupted ? device.over : device.discard}
          </Button>
        </>
      }
    />
  );
}
