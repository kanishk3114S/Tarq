import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useRead } from '../../app/useRead.js';
import { EmptyState } from '../../components/ui/display.jsx';
import { fill } from '../../lib/format.js';
import { localAudio } from '../../lib/local-audio.js';
import messages from '../../messages/insights.en.json';
import { Loaded } from '../settings/parts.jsx';
import { Failure, Reading, Result, Tries } from './Outcome.jsx';
import { Again } from './Again.jsx';
import { nameOf } from './name.js';

const { repair: copy } = messages;
const READING = ['listening', 'judging'];

/** What was said, what was weak about it, and what is looked at now. */
function Argument({ weak, lang }) {
  return (
    <section aria-labelledby="weak">
      <h2 id="weak" className="text-14 text-muted">
        {copy.yours}
      </h2>
      <blockquote lang={lang} className="mt-2 border-l-2 border-dashed border-warn pl-4 text-20">
        “{weak.quote.text}”
      </blockquote>
      <p className="display mt-6 text-20">{weak.criterion_name}</p>
      <p className="mt-1 text-16">{weak.weakness}</p>
      <p className="mt-2 text-16 text-muted">
        <span className="font-medium text-text">{copy.matters}.</span> {weak.why_it_matters}
      </p>
      <p className="mt-4 text-14 text-muted">{fill(copy.how, { criterion: weak.criterion_name })}</p>
    </section>
  );
}

function Repair({ debate, list, weak, others, refetch }) {
  const [again, setAgain] = useState(false);
  const [writing, setWriting] = useState(debate.input_mode === 'text');
  const newest = weak.attempts.at(-1);
  const done = weak.attempts.filter(({ state }) => state === 'done');
  const left = Math.min(weak.left, list.left_today);
  const next = others.find((other) => other.attempts.length === 0 && list.left_today > 0);
  const show = async () => {
    await refetch();
    setAgain(false);
  };
  const understood = newest?.state === 'done' && newest.input_type === 'voice';
  // The server has the words, so the copy on this device has done its work (VOICE-03).
  useEffect(() => {
    if (understood)
      void localAudio()
        .removeAll(nameOf(debate.id, weak.unit_id))
        .catch(() => {});
  }, [understood, debate.id, weak.unit_id]);
  let content;
  if (READING.includes(newest?.state)) content = <Reading key={newest.id} />;
  else if (newest?.state === 'failed' && !again)
    content = (
      <Failure
        debateId={debate.id}
        repair={newest}
        onRetried={show}
        onAgain={() => setAgain(true)}
        onWrite={() => {
          setWriting(true);
          setAgain(true);
        }}
      />
    );
  else if (newest?.state === 'done' && !again)
    content = (
      <Result
        weak={weak}
        repair={newest}
        lang={debate.language}
        onAgain={left > 0 ? () => setAgain(true) : null}
        next={next && `/app/debate/${debate.id}/repair/${encodeURIComponent(next.unit_id)}`}
        back={`/app/debate/${debate.id}/report`}
      />
    );
  else if (left > 0)
    content = <Again debate={debate} weak={weak} writing={writing} onWriting={setWriting} onSent={show} />;
  const none = left === 0 && (weak.left === 0 ? copy.noneLeft : copy.noneToday);
  return (
    <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <div className="flex min-w-0 flex-col gap-8">
        <Argument weak={weak} lang={debate.language} />
        <Tries attempts={newest?.state === 'done' && !again ? done.slice(0, -1) : done} lang={debate.language} />
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        {content}
        <p className="text-14 text-muted">
          {none ||
            `${weak.left === 1 ? copy.leftOne : fill(copy.left, { count: weak.left })} ${fill(copy.today, { count: list.left_today })}`}
        </p>
      </div>
    </div>
  );
}

/** One weak argument once more, in a minute (PRD 23.2). The report and its score stay as they are. */
export default function RepairPage() {
  const { id = '', unit = '' } = useParams();
  const base = `/debates/${encodeURIComponent(id)}`;
  const queries = useQueryClient();
  const debate = useRead(['debates', id], base);
  const list = useRead(['debates', id, 'repairs'], `${base}/repairs`, {
    refetchInterval: ({ state }) =>
      state.data?.arguments.some(({ attempts }) => READING.includes(attempts.at(-1)?.state)) ? 1000 : false,
  });
  const landed = list.data?.arguments
    .flatMap(({ attempts }) => attempts)
    .filter(({ state }) => state === 'done').length;
  useEffect(() => {
    if (!landed) return;
    // Home, the streak and the progress page count it.
    for (const key of ['dashboard', 'daily', 'achievements', 'analytics', 'quota'])
      void queries.invalidateQueries({ queryKey: [key] });
  }, [landed, queries]);
  const weak = list.data?.arguments.find((item) => item.unit_id === unit);
  const gone = [debate, list].some(({ error }) => error?.code === 'NOT_FOUND') || (list.data && !weak);
  const failed = [debate, list].find(({ isError }) => isError);
  return (
    <div className="page-x pb-16 pt-4">
      <Link to={`/app/debate/${id}/report`} className="link inline-flex min-h-touch items-center text-14">
        {copy.back}
      </Link>
      {gone ? (
        <EmptyState
          as="h1"
          title={copy.gone}
          text={copy.goneText}
          action={<ActionLink to="/app/history">{copy.all}</ActionLink>}
        />
      ) : (
        <>
          <h1 className="display mb-8 mt-2 text-title">{copy.title}</h1>
          <Loaded query={failed ?? (debate.data ? list : debate)}>
            {() => (
              <Repair
                key={unit}
                debate={debate.data}
                list={list.data}
                weak={weak}
                others={list.data.arguments.filter((item) => item !== weak)}
                refetch={list.refetch}
              />
            )}
          </Loaded>
        </>
      )}
    </div>
  );
}
