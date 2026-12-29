import { useState } from 'react';
import { Link } from 'react-router';
import { useRead } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, EmptyState } from '../../components/ui/display.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { counted, dayAndTime, fill } from '../../lib/format.js';
import copy from '../../messages/admin.en.json';
import messages from '../../messages/app.en.json';
import { Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { AskReason } from './AskReason.jsx';
import { useChange } from './useAdmin.js';

const { reviews: words } = copy;

/** What every report on this list shows, shared or not. */
export const About = ({ review }) => (
  <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-14 text-muted">
    {review.mode && <span>{messages.modes[review.mode]}</span>}
    {review.language && <span>{messages.onboarding.languages[review.language]}</span>}
    <time dateTime={review.at}>{dayAndTime(review.at)}</time>
    <span className="break-all">{fill(words.version, { version: review.evaluator_version })}</span>
  </p>
);

/** Take one off the list, with what was found. */
export function Resolve({ review, onDone }) {
  const change = useChange(['admin', 'reviews']);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setAsking(true)}>
        {words.resolve}
      </Button>
      {asking && (
        <AskReason
          open
          title={words.ask.title}
          text={words.ask.text}
          label={words.note}
          action={words.resolve}
          onClose={() => setAsking(false)}
          onSend={async (note) => {
            await change('POST', `/admin/reviews/${review.id}/resolve`, { note }, words.done);
            onDone?.();
          }}
        />
      )}
    </>
  );
}

const Row = ({ review }) => (
  <Surface as="li" className="flex flex-col items-start gap-4 p-5 sm:p-6">
    <div className="flex w-full flex-wrap items-start justify-between gap-3">
      <About review={review} />
      <Badge tone={review.shared ? 'good' : 'neutral'}>{review.shared ? words.shared : words.private}</Badge>
    </div>
    <p className="max-w-measure text-16 break-words">{review.reason ?? words.noReason}</p>
    <div className="flex flex-wrap items-center gap-3">
      {review.shared ? (
        <Link to={`/admin/reviews/${review.id}`} className="link inline-flex min-h-touch items-center text-16">
          {words.read}
        </Link>
      ) : (
        <span className="text-14 text-muted">{words.privateText}</span>
      )}
      <Resolve review={review} />
    </div>
  </Surface>
);

function List() {
  return (
    <Loaded query={useRead(['admin', 'reviews'], '/admin/reviews')}>
      {({ total, reviews }) =>
        reviews.length ? (
          <>
            <p role="status" className="text-14 text-muted">
              {counted(words.count, total)}
            </p>
            <ul className="stagger mt-4 flex flex-col gap-3">
              {reviews.map((review) => (
                <Row key={review.id} review={review} />
              ))}
            </ul>
          </>
        ) : (
          <EmptyState title={words.empty} text={words.emptyText} />
        )
      }
    </Loaded>
  );
}

export default function ReviewsPage() {
  return (
    <AdminPage area="reviews" title={words.title} text={words.text}>
      {() => <List />}
    </AdminPage>
  );
}
