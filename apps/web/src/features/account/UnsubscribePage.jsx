import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { ErrorState, Loading, Skeleton } from '../../components/ui/display.jsx';
import { Ambient } from '../../components/ui/InteractiveSurface.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';

const { unsubscribe: copy } = messages;

/** One click in an email ends that kind of email, without signing in (NOTIF-01). */
export default function UnsubscribePage() {
  const { session } = useSession();
  const { hash } = useLocation();
  // Kept here, so it can leave the address, and with it the history of the browser.
  const [token] = useState(() => hash.slice(1));
  const [answer, setAnswer] = useState(/** @type {{stopped?: string, error?: any} | null} */ (null));
  // Cut short on the way, or not one of ours. Trying again changes nothing.
  const isBroken = ['BAD_REQUEST', 'VALIDATION_ERROR'].includes(answer?.error?.code);
  const sent = useRef(false);
  const send = async () => {
    setAnswer(null);
    try {
      setAnswer(await session.anonymous('/notifications/unsubscribe', { token }));
    } catch (error) {
      setAnswer({ error });
    }
  };
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    window.history.replaceState(window.history.state, '', window.location.pathname);
    void send();
  });
  return (
    <div className="enter-page page-x flex max-w-measure flex-col items-start gap-6 py-16">
      <Ambient />
      <h1 className="display text-title">{answer?.stopped ? copy.done : copy.title}</h1>
      {!answer && (
        <Loading label={copy.working}>
          <Skeleton className="h-6 w-full max-w-narrow" />
        </Loading>
      )}
      {answer?.stopped && (
        <p role="status" className="text-18 text-muted">
          {fill(copy.stopped, { kind: copy.kinds[answer.stopped] })}
        </p>
      )}
      {answer?.error && (
        <ErrorState
          title={copy.failed}
          text={isBroken ? copy.broken : errorText(answer.error)}
          onRetry={isBroken ? undefined : () => void send()}
          retryLabel={publicMessages.common.retry}
          requestId={answer.error.requestId}
          requestIdLabel={publicMessages.common.requestId}
        />
      )}
      <Link to="/app/settings/notifications" className="link inline-flex min-h-touch items-center text-16">
        {copy.settings}
      </Link>
    </div>
  );
}
