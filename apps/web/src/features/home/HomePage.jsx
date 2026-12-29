import { useId } from 'react';
import { Link, Navigate } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { QuoteBlock } from '../../components/debate/talk.jsx';
import { ArrowRightIcon, CheckIcon } from '../../components/icons.jsx';
import { SKILL_NAMES } from '../../components/scoring/skills.js';
import { Badge, ErrorState, SideBadge, Skeleton } from '../../components/ui/display.jsx';
import { SideLight, Surface } from '../../components/ui/InteractiveSurface.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { StreakLine } from '../daily/StreakLine.jsx';
import { DebateRow } from '../debates/DebateRow.jsx';
import { ScoredSteps } from '../debates/ScoredSteps.jsx';
import { choicesOf } from '../debates/words.js';
import { VoicesArt } from '../landing/VoicesArt.jsx';
import { WEAK_SEGMENTS } from '../landing/example-data.js';
import { Loaded } from '../settings/parts.jsx';

const { home, modes, sides, debates: words } = messages;
const { common, landing } = publicMessages;
const setupPath = (mode) => `/app/debate/new?mode=${mode}`;
const reportPath = (_mode, id) => `/app/debate/${id}/report`;
/** Where each next step leads. Everything else is one debate, or the setup of a new one. */
const NEXT_PATHS = { read_report: reportPath, repair: reportPath, daily_challenge: () => '/app/daily' };

/** One block of the page. When its data is missing it says so and leaves the others alone (DASH-03). */
function Block({ title, block, aside, query, panel = false, children }) {
  const id = useId();
  const Tag = panel ? Surface : 'section';
  return (
    <Tag {...(panel && { as: 'section' })} aria-labelledby={id} className={panel ? 'p-5 sm:p-6' : undefined}>
      <div className={`flex items-center justify-between gap-4 ${panel ? 'mb-2' : 'min-h-touch'}`}>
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
    </Tag>
  );
}

/** The largest thing on the page, in the light of a side when the debate has one. */
const MainPanel = ({ title, text, side = 'explore', children }) => (
  <Surface as="section" className="flex flex-col items-start justify-center gap-6 overflow-hidden p-6 sm:p-8">
    <SideLight side={side} />
    <span
      aria-hidden="true"
      data-side={side}
      className="voices-corner absolute inset-y-6 right-0 -z-1 hidden w-1/2 lg:block"
    >
      <VoicesArt />
    </span>
    <div className="flex max-w-measure flex-col gap-2 lg:max-w-narrow">
      <h2 className="display text-28">{title}</h2>
      {text && <p className="max-w-measure text-16 text-muted">{text}</p>}
    </div>
    {children}
  </Surface>
);

function Resume({ debate }) {
  return (
    <MainPanel title={home.resume.title} side={debate.user_position}>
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
  const { kind, mode, debate_id: id, skill } = action;
  const { title, text, action: label } = home.next[kind];
  const slots = { mode: modes[mode ?? suggested], skill: SKILL_NAMES[skill] ?? '' };
  const to = NEXT_PATHS[kind]?.(mode, id) ?? (id ? `/app/debate/${id}` : setupPath(mode ?? suggested));
  return (
    <MainPanel title={fill(title, slots)} text={fill(text, slots)}>
      <ActionLink to={to}>{fill(label, slots)}</ActionLink>
    </MainPanel>
  );
}

/** One sheet for every voice that takes part. */
const SHEETS = { solo: ['bg-for'], duo: ['bg-against', 'bg-for'], group: ['bg-paper', 'bg-against', 'bg-for'] };

/** Three small folders. The whole folder leads to the setup. */
function QuickStart({ setups }) {
  return (
    <div className="@container">
      <ul className="stagger mt-3 grid gap-5 @measure:grid-cols-3">
        {Object.entries(setups).map(([mode, { reason, from, defaults }]) => (
          <li key={mode} className="mini lift">
            {SHEETS[mode].map((color, index) => (
              <span
                key={color}
                aria-hidden="true"
                className={`mini-sheet ${color}`}
                style={{ '--place': index + 3 - SHEETS[mode].length }}
              />
            ))}
            <Surface className="flex w-full flex-col p-5">
              <h3 className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="display text-24">{modes[mode]}</span>
                {reason && <Badge>{words.closed[reason]}</Badge>}
              </h3>
              <p className="mt-2 text-14 text-muted">{home.modeTexts[mode]}</p>
              <p className="mt-3 text-14">
                {fill(from === 'last_debate' ? home.start.last : home.start.first, {
                  choices: choicesOf({ mode, ...defaults }),
                })}
              </p>
              <Link
                to={setupPath(mode)}
                aria-label={fill(home.start.setUpMode, { mode: modes[mode] })}
                className="group mt-auto flex min-h-touch items-center justify-between pt-3 text-16 font-medium before:absolute before:inset-0 before:rounded-panel"
              >
                {home.start.setUp}
                <ArrowRightIcon className="motion-spring size-5 text-muted group-hover:translate-x-1 group-hover:text-text" />
              </Link>
            </Surface>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Strongest and weakest, only when they are really apart (SKILL-03). */
const Skills = ({ scored_debates: count, needed, strongest, weakest }) =>
  count < needed ? (
    <>
      <p className="text-16 text-muted">{fill(home.skills.text, { needed })}</p>
      <ScoredSteps count={count} needed={needed} />
    </>
  ) : (
    <>
      {strongest ? (
        <dl className="flex flex-col gap-3">
          {[
            [home.skills.strongest, strongest],
            [home.skills.weakest, weakest],
          ].map(([label, skill]) => (
            <div key={label}>
              <dt className="text-14 text-muted">{label}</dt>
              <dd className="text-18">{SKILL_NAMES[skill]}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-16 text-muted">{home.skills.close}</p>
      )}
      <Link to="/app/progress" className="link mt-2 inline-flex min-h-touch items-center text-14">
        {home.skills.all}
      </Link>
    </>
  );

/** The topic of today and how long somebody has kept going (PRD 20, block 4). */
const Daily = ({ topic, debate_id: debateId, streak }) => (
  <>
    {topic ? <p className="text-18">{topic.title}</p> : <p className="text-16 text-muted">{home.daily.none}</p>}
    {debateId && (
      <p className="mt-2 flex items-center gap-2 text-14">
        <CheckIcon className="size-4 shrink-0 text-good" />
        {home.daily.done}
      </p>
    )}
    <div className="mt-4 border-t border-hairline pt-2">
      <StreakLine streak={streak} />
    </div>
    <Link to="/app/daily" className="link mt-2 inline-flex min-h-touch items-center text-14">
      {debateId ? home.daily.look : home.daily.take}
    </Link>
  </>
);

/** A dash when there is no score, never a zero (PRD 20). */
const Score = ({ value }) =>
  value === null ? (
    <td className="py-2 text-right text-muted">
      <span aria-hidden="true">—</span>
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
      <Surface className="mt-4 p-5 sm:p-6">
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
      </Surface>
    </div>
  );
}

const waiting = (
  <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_17rem]">
    <div className="flex flex-col gap-10">
      <Skeleton className="h-figure-md w-full" />
      <Skeleton className="h-figure w-full" />
    </div>
    <div className="flex flex-col gap-6">
      <Skeleton className="h-figure-md w-full" />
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
          {({ resume, next_action: next, quick_start: start, daily, skills, scores, recent }) => (
            // On a phone the blocks follow each other as PRD 20 orders them, so the list of debates comes last.
            <div className="grid gap-x-6 gap-y-10 md:grid-cols-[minmax(0,1fr)_17rem] md:grid-rows-[auto_1fr]">
              <div className="flex min-w-0 flex-col gap-10">
                {resume.ok && resume.data ? (
                  <Resume debate={resume.data} />
                ) : next.ok ? (
                  <NextAction action={next.data} suggested={suggested} />
                ) : null}
                <Block title={home.start.title} block={start} query={query}>
                  {(setups) => <QuickStart setups={setups} />}
                </Block>
              </div>
              <div className="flex min-w-0 flex-col gap-6 md:col-start-2 md:row-span-2 md:row-start-1">
                <Block panel title={home.daily.title} block={daily} query={query}>
                  {(data) => <Daily {...data} />}
                </Block>
                <Block panel title={home.skills.title} block={skills} query={query}>
                  {(data) => <Skills {...data} />}
                </Block>
                <Block panel title={home.scores.title} block={scores} query={query}>
                  {(data) => <Scores scores={data} />}
                </Block>
              </div>
              <div className="min-w-0">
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
                      <ul className="stagger mt-3 flex flex-col gap-3">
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
            </div>
          )}
        </Loaded>
      </div>
    </div>
  );
}
