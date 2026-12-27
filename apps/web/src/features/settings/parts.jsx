import { useId } from 'react';
import { ErrorState, Loading, Skeleton } from '../../components/ui/display.jsx';
import { errorText } from '../../lib/errors.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/en.json';

/** One subject in the settings: its name, what it means, and its controls. */
export function Group({ title, text, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="border-t border-hairline py-8 first:border-t-0 first:pt-0">
      <h2 id={id} className="display text-20">
        {title}
      </h2>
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
