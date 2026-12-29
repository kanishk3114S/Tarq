import { useMemo, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useRead } from '../../app/useRead.js';
import { SegmentedControl } from '../../components/ui/choices.jsx';
import { EmptyState } from '../../components/ui/display.jsx';
import messages from '../../messages/insights.en.json';
import room from '../../messages/room.en.json';
import { lineOf, linesOf } from '../report/lines.js';
import { useReport } from '../report/useReport.js';
import { Loaded } from '../settings/parts.jsx';
import { Tree } from './Tree.jsx';
import { treeOf } from './tree.js';

const { map: copy } = messages;
const VIEWS = ['map', 'outline'].map((value) => ({ value, label: copy.views[value] }));
const hasRoom = () => window.matchMedia('(min-width: 60rem)').matches;

function Shown({ data, graph }) {
  const { debate, evaluation } = data;
  // Phones start with the outline, and it is there for everybody else, too (MAP-04).
  const [view, setView] = useState(() => (hasRoom() ? 'map' : 'outline'));
  const items = useMemo(() => treeOf(graph), [graph]);
  const lines = useMemo(() => linesOf(data), [data]);
  const turnOf = Object.fromEntries(evaluation.turns.map(({ label, turn_id: id }) => [label, id]));
  const placeOf = ({ quote }) => {
    const line = lineOf(quote, lines, turnOf);
    return line && `/app/debate/${debate.id}/replay?at=${encodeURIComponent(line.key)}`;
  };
  return (
    <>
      <div className="mb-6 mt-6 flex flex-wrap items-center justify-between gap-4">
        <SegmentedControl label={copy.view} hideLabel value={view} onChange={setView} options={VIEWS} />
        {graph.nodes.some(({ added }) => added) && <p className="text-14 text-muted">{copy.legend}</p>}
      </div>
      <Tree items={items} view={view} lang={debate.language} placeOf={placeOf} />
    </>
  );
}

/** What was argued, and how it hangs together (PRD 23.4). */
export default function MapPage() {
  const { id = '' } = useParams();
  const { query, debate } = useReport(id);
  const map = useRead(['debates', id, 'argument-map'], `/debates/${encodeURIComponent(id)}/argument-map`);
  const report = `/app/debate/${id}/report`;
  if (debate.data && !debate.data.ended_at) return <Navigate to={`/app/debate/${id}`} replace />;
  if (debate.error?.code === 'NOT_FOUND')
    return (
      <div className="page-x py-8">
        <EmptyState
          as="h1"
          title={room.frame.gone}
          text={room.frame.goneText}
          action={<ActionLink to="/app/history">{room.report.back}</ActionLink>}
        />
      </div>
    );
  return (
    <div className="page-x pb-16 pt-4">
      <Link to={report} className="link inline-flex min-h-touch items-center text-14">
        {copy.back}
      </Link>
      <h1 className="display mt-2 text-title">{copy.title}</h1>
      <Loaded query={map}>
        {(graph) =>
          graph.status === 'ready' ? (
            <>
              <p className="mt-2 max-w-measure text-16 text-muted">{copy.text}</p>
              <Loaded query={query}>{(data) => <Shown data={data} graph={graph} />}</Loaded>
            </>
          ) : (
            <div className="mt-6">
              <EmptyState
                title={copy.noneTitle}
                text={copy.none[graph.reason]}
                action={<ActionLink to={report}>{copy.back}</ActionLink>}
              />
            </div>
          )
        }
      </Loaded>
    </div>
  );
}
