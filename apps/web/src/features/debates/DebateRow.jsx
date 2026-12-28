import { Link } from 'react-router';
import { SideBadge } from '../../components/ui/display.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { dayAndTime } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { lengthOf, resultOf } from './words.js';

const { sides, modes } = messages;
const EDGES = { for: 'bg-for', against: 'bg-against', explore: 'bg-line-strong' };

/** One debate in a list (HIST-01). The whole card is the link; `aside` lies on top of it. */
export function DebateRow({ debate, aside }) {
  const { score, text } = resultOf(debate);
  return (
    <Surface
      as="li"
      className="lift grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 py-4 pl-6 pr-4 md:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_auto]"
    >
      <span aria-hidden="true" className={`side-edge ${EDGES[debate.user_position]}`} />
      <div className="min-w-0">
        <Link
          to={`/app/debate/${debate.id}`}
          lang={debate.language}
          className="block text-18 font-medium before:absolute before:inset-0 before:rounded-panel"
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
      <p className="col-start-1 row-start-2 text-14 text-muted md:col-start-2 md:row-start-1 md:text-right">
        {score !== null && <span className="tabular mr-2 text-20 text-text">{score}</span>}
        {text}
      </p>
      {aside && <div className="relative col-start-2 row-start-1 md:col-start-3">{aside}</div>}
    </Surface>
  );
}
