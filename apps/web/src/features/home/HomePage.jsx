import { useId } from 'react';
import { Link, Navigate } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { QuoteBlock } from '../../components/debate/talk.jsx';
import { Badge, ErrorState, SideBadge, Skeleton } from '../../components/ui/display.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { DebateRow } from '../debates/DebateRow.jsx';
import { ScoredSteps } from '../debates/ScoredSteps.jsx';
import { choicesOf } from '../debates/words.js';
import { WEAK_SEGMENTS } from '../landing/example-data.js';
import { Loaded } from '../settings/parts.jsx';

const { home, modes, sides, debates: words } = messages;
const { common, landing } = publicMessages;
const setupPath = (mode) => `/app/debate/new?mode=${mode}`;

/** One block of the page. When its data is missing it says so and leaves the others alone (DASH-03). */
function Block({ title, block, aside, query, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="flex min-h-touch items-center justify-between gap-4">
        <h2 id={id} className="display text-20">
          {title}
        </h2>
        {aside}
      </div>
      {block.ok ? (
        children(block.data)
      ) : (
        <ErrorState
          as="h3"
          title={home.recent.failed}
          text={messages.errors.fallback}
          onRetry={() => query.refetch()}
          retrying={query.isFetching}
          retryLabel={common.retry}
        />
      )}
    </section>
  );
}

const MainPanel = ({ title, text, children }) => (
  <section className="panel rim flex flex-col items-start gap-6 p-6 sm:p-8">
    <div className="flex flex-col gap-2">
      <h2 className="display text-28">{title}</h2>
      {text && <p className="max-w-measure text-16 text-muted">{text}</p>}
    </div>
    {children}
  </section>
);

function Resume({ debate }) {
  return (
    <MainPanel title={home.resume.title}>
      <div className="flex flex-col items-start gap-3">
        <p lang={debate.language} className="text-20">
          {debate.topic.title}
        </p>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-2 text-14 text-muted">
          <SideBadge side={debate.user_position} label={sides[debate.user_position]} />
          <span>{modes[debate.mode]}</span>
          <span>{words.status[debate.status]}</span>
        </p>
      </div>
      <ActionLink to={`/app/debate/${debate.id}`}>{home.resume.action}</ActionLink>
    </MainPanel>
  );
}

/** The one thing to do now (PRD 20). */
function NextAction({ action, suggested }) {
  const { kind, mode, debate_id: id } = action;
  const { title, text, action: label } = home.next[kind];
  const slots = { mode: modes[mode ?? suggested] };
  return (
    <MainPanel title={fill(title, slots)} text={fill(text, slots)}>
      <ActionLink to={id ? `/app/debate/${id}` : setupPath(mode ?? suggested)}>{fill(label, slots)}</ActionLink>
    </MainPanel>
  );
}

function QuickStart({ setups }) {
  return (
    <ul>
      {Object.entries(setups).map(([mode, { available, from, defaults }]) => (
        <li
          key={mode}
          className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-hairline py-4 first:border-t-0"
        >
          <div className="min-w-0 grow basis-figure">
            <h3 className="flex items-center gap-3 text-18 font-medium">
              {modes[mode]}
              {!available && <Badge>{words.soon}</Badge>}
            </h3>
            <p className="text-16 text-muted">{home.modeTexts[mode]}</p>
            <p className="text-14 text-muted">
              {fill(from === 'last_debate' ? home.start.last : home.start.first, {
                choices: choicesOf({ mode, ...defaults }),
              })}
            </p>
          </div>
          <ActionLink
            to={setupPath(mode)}
            variant="secondary"
            aria-label={fill(home.start.setUpMode, { mode: modes[mode] })}
          >
            {home.start.setUp}
          </ActionLink>
        </li>
      ))}
    </ul>
  );
}

const Skills = ({ scored_debates: count, needed }) =>
  count < needed ? (
    <>
      <p className="text-16 text-muted">{fill(home.skills.text, { needed })}</p>
      <ScoredSteps count={count} needed={needed} />
    </>
  ) : (
    <p className="text-16 text-muted">{fill(home.skills.enough, { count })}</p>
  );

/** A dash when there is no score, never a zero (PRD 20). */
const Score = ({ value }) =>
  value === null ? (
    <td className="py-2 text-right text-muted">
      <span aria-hidden="true">-</span>
      <span className="sr-only">{home.scores.none}</span>
    </td>
  ) : (
    <td className="tabular py-2 text-right text-18">{value}</td>
  );

const Scores = ({ scores }) => (
  <table className="w-full text-16">
    <thead>
      <tr className="text-14 text-muted">
        {['mode', 'latest', 'best'].map((column) => (
          <th key={column} scope="col" className={`py-2 font-normal ${column === 'mode' ? 'text-left' : 'text-right'}`}>
            {home.scores[column]}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {Object.entries(scores).map(([mode, { latest, best }]) => (
        <tr key={mode} className="border-t border-hairline">
          <th scope="row" className="py-2 text-left font-medium">
            {modes[mode]}
          </th>
          <Score value={latest} />
          <Score value={best} />
        </tr>
      ))}
    </tbody>
  </table>
);

/** The same made up report as on the landing page, one note of it, and it says that it is an example. */
function ExampleNote() {
  const { sample } = landing;
  const { lang, segments, suggestions } = sample.content.en;
  const { seconds, text } = segments[WEAK_SEGMENTS[0]];
  return (
    <div>
      <p className="max-w-measure text-16 text-muted">{home.recent.empty}</p>
      <div className="mt-4 rounded-panel border border-hairline p-5 sm:p-6">
        <h3>
          <Badge>{common.example}</Badge>
        </h3>
        <QuoteBlock
          kind="weak"
          number={1}
          lang={lang}
          seconds={seconds}
          quote={text}
          {...sample.weak[0]}
          suggestion={{ label: sample.suggestion, text: suggestions[0] }}
        />
      </div>
    </div>
  );
}

const waiting = (
  <div className="grid gap-12 md:grid-cols-[minmax(0,1fr)_17rem]">
    <div className="flex flex-col gap-8">
      <Skeleton className="h-figure-md w-full" />
      <Skeleton className="h-figure w-full" />
    </div>
    <div className="flex flex-col gap-8">
      <Skeleton className="h-figure-sm w-full" />
      <Skeleton className="h-figure-sm w-full" />
    </div>
  </div>
);

export default function HomePage() {
  const { user } = useSession();
  const pending = user.onboarding.status === 'pending';
  const query = useRead(['dashboard'], '/dashboard', { enabled: !pending });
  if (pending) return <Navigate to="/app/onboarding" replace />;
  const suggested = user.onboarding.recommendation.mode;
  return (
    <div className="page-x py-8">
      <h1 className="display text-title">{fill(home.title, { name: user.display_name })}</h1>
      <div className="mt-6 md:mt-8">
        <Loaded query={query} skeleton={waiting}>
          {({ resume, next_action: next, quick_start: start, skills, scores, recent }) => (
            <div className="grid gap-x-16 gap-y-12 md:grid-cols-[minmax(0,1fr)_17rem]">
              <div className="flex min-w-0 flex-col gap-12">
                {resume.ok && resume.data ? (
                  <Resume debate={resume.data} />
                ) : next.ok ? (
                  <NextAction action={next.data} suggested={suggested} />
                ) : null}
                <Block title={home.start.title} block={start} query={query}>
                  {(setups) => <QuickStart setups={setups} />}
                </Block>
                <Block
                  title={home.recent.title}
                  block={recent}
                  query={query}
                  aside={
                    recent.data?.length > 0 && (
                      <Link to="/app/history" className="link inline-flex min-h-touch items-center text-14">
                        {home.recent.all}
                      </Link>
                    )
                  }
                >
                  {(debates) =>
                    debates.length ? (
                      <ul>
                        {debates.map((debate) => (
                          <DebateRow key={debate.id} debate={debate} />
                        ))}
                      </ul>
                    ) : (
                      <ExampleNote />
                    )
                  }
                </Block>
              </div>
              <div className="flex flex-col gap-12">
                <Block title={home.skills.title} block={skills} query={query}>
                  {(data) => <Skills {...data} />}
                </Block>
                <Block title={home.scores.title} block={scores} query={query}>
                  {(data) => <Scores scores={data} />}
                </Block>
              </div>
            </div>
          )}
        </Loaded>
      </div>
    </div>
  );
}
