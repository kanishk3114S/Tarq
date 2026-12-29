import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';
import { DeviceCard } from '../room/DeviceCard.jsx';

const { duo, frame } = messages;

/**
 * The answer did not come, and nothing that was said is lost (DUO-17).
 * @param {{work: any, title?: string, text: string, otherWay?: {label: string, busy?: boolean, onClick: () => void} | false,
 *   onRetry: () => void, onEnd: () => void}} props
 */
export function Failed({ work, title = duo.failedTitle, text, otherWay, onRetry, onEnd }) {
  return (
    <DeviceCard
      title={title}
      text={text}
      actions={
        <>
          <Button loading={work.busy === 'retry'} loadingLabel={duo.retrying} onClick={onRetry}>
            {duo.retry}
          </Button>
          {otherWay && (
            <Button variant="secondary" loading={otherWay.busy} onClick={otherWay.onClick}>
              {otherWay.label}
            </Button>
          )}
          <Button variant="ghost" onClick={onEnd}>
            {frame.end}
          </Button>
        </>
      }
    >
      <FormError>{work.error && errorText(work.error)}</FormError>
    </DeviceCard>
  );
}

/** Two answers in a row missed the question (DUO-06). It is an offer and never happens by itself. */
export function Offer({ work, onEasier, onKeep, onEnd }) {
  return (
    <DeviceCard
      title={duo.offerTitle}
      text={duo.offerText}
      actions={
        <>
          <Button loading={work.busy === 'easier'} onClick={onEasier}>
            {duo.easier}
          </Button>
          <Button variant="secondary" onClick={onKeep}>
            {duo.keep}
          </Button>
          <Button variant="ghost" onClick={onEnd}>
            {frame.end}
          </Button>
        </>
      }
    />
  );
}
