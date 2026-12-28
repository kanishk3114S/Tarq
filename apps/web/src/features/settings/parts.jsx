import { useId } from 'react';
import { CheckIcon, SpinnerIcon } from '../../components/icons.jsx';
import { ErrorState, Loading, Skeleton } from '../../components/ui/display.jsx';
import { errorText } from '../../lib/errors.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/en.json';

/** What happens to a change that saves itself. Failures come as a message that says the old value is back. */
const SaveState = ({ state }) => (
  <p role="status" className="flex min-h-6 shrink-0 items-center text-14 text-muted">
    {state && (
      <span key={state} className="enter-fade inline-flex items-center gap-2">
        {state === 'saved' ? (
          <CheckIcon className="enter-pop size-4 text-good" />
        ) : (
          <SpinnerIcon className="size-4 spin-slow" />
        )}
        {app.common[state]}
      </span>
    )}
  </p>
);

/**
 * One subject in the settings: its name, what it means, and its controls.
 * @param {{title: string, text?: string, save?: '' | 'saving' | 'saved', children?: import('react').ReactNode}} props
 *   `save` is for groups whose controls save themselves.
 */
export function Group({ title, text, save, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="panel rim p-5 sm:p-7">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={id} className="display text-24">
          {title}
        </h2>
        {save !== undefined && <SaveState state={save} />}
      </div>
      {text && <p className="mt-1 max-w-measure text-14 text-muted">{text}</p>}
      <div className="mt-5 flex flex-col items-stretch gap-6">{children}</div>
    </section>
  );
}

/** A failed request with its reason, Retry and the id of the request. */
export const Failed = ({ error, onRetry, retrying }) => (
  <ErrorState
    title={app.errors.title}
    text={errorText(error)}
    onRetry={onRetry}
    retrying={retrying}
    retryLabel={messages.common.retry}
    requestId={error?.requestId}
    requestIdLabel={messages.common.requestId}
  />
);

/** Loading, failed or there: what every screen with data goes through. */
export function Loaded({ query, children, skeleton }) {
  if (query.data !== undefined) return children(query.data);
  if (query.isError) return <Failed error={query.error} onRetry={() => query.refetch()} retrying={query.isFetching} />;
  return (
    <Loading label={app.common.loading}>
      {skeleton ?? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-6 w-full max-w-narrow" />
          <Skeleton className="h-touch w-full" />
          <Skeleton className="h-touch w-full" />
        </div>
      )}
    </Loading>
  );
}
