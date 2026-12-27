import { Link } from 'react-router';
import { SideBadge } from '../../components/ui/display.jsx';
import { dayAndTime } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { lengthOf, resultOf } from './words.js';

const { sides, modes } = messages;

/** One debate in a list (HIST-01). The whole row is the link; `aside` lies on top of it. */
export function DebateRow({ debate, aside }) {
  const { score, text } = resultOf(debate);
  return (
    <li className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-t border-hairline py-4 first:border-t-0 md:grid-cols-[minmax(0,1fr)_13rem_2.75rem]">
      <div className="min-w-0">
        <Link
          to={`/app/debate/${debate.id}`}
          lang={debate.language}
          className="block text-18 font-medium before:absolute before:inset-0 before:rounded-control hover:underline"
        >
          {debate.topic.title}
        </Link>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-14 text-muted">
          <SideBadge side={debate.user_position} label={sides[debate.user_position]} />
          <span>{modes[debate.mode]}</span>
          <span>{lengthOf(debate)}</span>
          <time dateTime={debate.created_at}>{dayAndTime(debate.created_at)}</time>
        </p>
      </div>
      <p className="col-start-1 row-start-2 text-14 text-muted md:col-start-2 md:row-start-1">
        {score !== null && <span className="tabular mr-2 text-20 text-text">{score}</span>}
        {text}
      </p>
      {aside && <div className="relative col-start-2 row-start-1 md:col-start-3">{aside}</div>}
    </li>
  );
}
