import { Link, useNavigate, useParams } from 'react-router';
import { useRead } from '../../app/useRead.js';
import { SideBadge } from '../../components/ui/display.jsx';
import { fill } from '../../lib/format.js';
import copy from '../../messages/admin.en.json';
import messages from '../../messages/app.en.json';
import { Group, Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { About, Resolve } from './ReviewsPage.jsx';

const { reviews: words } = copy;

function Shared({ review }) {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 lang={review.language ?? undefined} className="display text-28 break-words">
          {review.title}
        </h2>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <SideBadge side={review.user_position} label={messages.sides[review.user_position]} />
          <About review={review} />
        </div>
      </div>
      <Group title={words.reason}>
        <p className="text-16 break-words">{review.reason ?? words.noReason}</p>
        <div>
          <Resolve review={review} onDone={() => navigate('/admin/reviews')} />
        </div>
      </Group>
      <Group title={words.verdict}>
        <p className="text-16">{review.verdict}</p>
        <p className="tabular text-20">
          {review.overall === null ? words.noTotal : fill(words.total, { score: review.overall })}
        </p>
        <ul aria-label={words.criteria} className="flex flex-col divide-y divide-hairline">
          {review.criteria.map(({ key, name, level, reason }) => (
            <li key={key} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
              <span className="text-16 font-medium">
                {name}
                <span className="block text-14 font-normal text-muted">
                  {level === null ? words.noLevel : fill(words.level, { level })}
                </span>
              </span>
              <span className="text-16">{reason}</span>
            </li>
          ))}
        </ul>
      </Group>
      <Group title={words.words}>
        <ol className="flex flex-col gap-5">
          {review.turns.map(({ id, participant, content }) => (
            <li key={id}>
              <p className="text-14 text-muted">{words.speakers[participant]}</p>
              <p lang={review.language ?? undefined} className="mt-1 text-16 break-words whitespace-pre-line">
                {content}
              </p>
            </li>
          ))}
        </ol>
      </Group>
    </div>
  );
}

function Read() {
  const { id = '' } = useParams();
  // Every look is written down, so it is not read again just because the window got focus.
  const query = useRead(['admin', 'review', id], `/admin/reviews/${encodeURIComponent(id)}`, {
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  return (
    <>
      <Link to="/admin/reviews" className="link -mt-3 mb-5 inline-flex min-h-touch items-center text-14">
        {words.back}
      </Link>
      <Loaded query={query}>{(review) => <Shared review={review} />}</Loaded>
    </>
  );
}

export default function ReviewPage() {
  return (
    <AdminPage area="reviews" title={words.title} narrow>
      {() => <Read />}
    </AdminPage>
  );
}
