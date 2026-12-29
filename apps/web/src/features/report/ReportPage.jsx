import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import rubrics from '../../../../../config/rubrics.json';
import { ActionLink } from '../../app/AppShell.jsx';
import { TranscriptSegment } from '../../components/debate/talk.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { EmptyState, SideBadge } from '../../components/ui/display.jsx';
import { SideLight, Surface } from '../../components/ui/InteractiveSurface.jsx';
import { errorText } from '../../lib/errors.js';
import { clock, dayAndTime, fill, longDate } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';
import { useDebateActions } from '../debates/useDebateActions.js';
import { speakerName } from '../room/speakers.js';
import { useWork } from '../room/useWork.js';
import { Loaded } from '../settings/parts.jsx';
import { Comparison, Criteria } from './Criteria.jsx';
import { Moved } from './Discussion.jsx';
import { Fairness } from './Fairness.jsx';
import { Note, Number, Part, Place } from './Notes.jsx';
import { Rounds } from './Rounds.jsx';
import { Limits, Score } from './Score.jsx';
import { linesOf, notesOf } from './lines.js';
import { useReport } from './useReport.js';

const { report: copy } = messages;
const criterionName = (mode, key) => rubrics.modes[mode].find((criterion) => criterion.key === key)?.name ?? key;

/** The one thing to do next, and the button that starts it (blocks 3). */
function Next({ debate, step }) {
  const navigate = useNavigate();
  const { busy, failure, repeat } = useDebateActions(debate);
  const again = async (other) => {
    const made = await repeat(other);
    if (made) navigate(`/app/debate/${made.id}`);
  };
  return (
    <Surface className="p-6 sm:p-7">
      <SideLight side={debate.user_position} />
      <h2 className="text-14 text-muted">{copy.next}</h2>
      <p className="display mt-1 text-24">{criterionName(debate.mode, step.criterion)}</p>
      <p className="mt-2 max-w-measure text-18">{step.instruction}</p>
      <div className="mt-5 flex flex-wrap gap-3 print:hidden">
        <Button loading={busy === 'again'} loadingLabel={copy.working} onClick={() => void again(false)}>
          {copy.tryAgain}
        </Button>
        {debate.user_position !== 'explore' && (
          <Button
            variant="secondary"
            loading={busy === 'other'}
            loadingLabel={copy.working}
            onClick={() => void again(true)}
          >
            {copy.otherSide}
          </Button>
        )}
      </div>
      <FormError>{failure && errorText(failure)}</FormError>
    </Surface>
  );
}

const List = ({ title, items }) =>
  items.length > 0 && (
    <div className="mt-3">
      <h3 className="text-14 text-muted">{title}</h3>
      <ul className="mt-1 flex list-inside list-disc flex-col gap-2 text-16">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );

/** What was said, with the numbers of the notes on their lines. */
function Transcript({ debate, lines, notes }) {
  return (
    <Part
      title={copy.transcript}
      aside={
        <Place debateId={debate.id} note={{ line: lines[0], number: '' }}>
          {copy.replay}
        </Place>
      }
    >
      <div lang={debate.language} className="-mx-3">
        {lines.map((line, index) => {
          const marks = notes.filter(({ line: of }) => of?.key === line.key);
          const first = debate.mode !== 'solo' && lines[index - 1]?.turn_id !== line.turn_id;
          return (
            <div key={line.key}>
              {first && (
                <p lang="en" className="mt-4 px-3 text-14 font-medium text-muted">
                  {speakerName(line.participant)}
                </p>
              )}
              <TranscriptSegment
                seconds={debate.mode === 'solo' ? line.seconds : null}
                text={line.text}
                marks={marks.map(({ kind, number }) => ({
                  kind,
                  number,
                  href: `#note-${number}`,
                  label: `${copy.place} ${number}`,
                }))}
              />
            </div>
          );
        })}
      </div>
    </Part>
  );
}

function Facts({ debate, evaluation }) {
  const facts = [
    [app.debate.mode, app.modes[debate.mode]],
    [app.debate.difficulty, app.onboarding.difficulties[debate.difficulty]],
    [app.debate.created, longDate(debate.started_at)],
    ...(debate.user_speaking_ms ? [[copy.duration, clock(debate.user_speaking_ms / 1000)]] : []),
    [copy.evaluator, evaluation.evaluator_version],
  ];
  return (
    <Part title={copy.facts}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 text-14">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <Link to="/how-scoring-works" className="link mt-3 inline-flex min-h-touch items-center text-14 print:hidden">
        {copy.howScored}
      </Link>
    </Part>
  );
}

/** The eleven blocks, in the order of PRD 11.1. */
function Report({ data }) {
  const { debate, evaluation, turns } = data;
  const { report } = evaluation;
  const lines = linesOf(data);
  const notes = notesOf(evaluation, lines);
  const lang = debate.language;
  const at = (of) => notes.filter((note) => note.of === of);
  const [strong] = at('strong');
  return (
    <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
      <div className="flex min-w-0 flex-col gap-10">
        <Score evaluation={evaluation} />
        <Limits labels={evaluation.labels} />
        <Next debate={debate} step={report.next_step} />
        <Part title={copy.strongest}>
          {strong ? (
            <Note debateId={debate.id} lang={lang} note={strong}>
              {report.strongest.why_it_worked}
            </Note>
          ) : (
            <p className="text-16 text-muted">{copy.noStrongest}</p>
          )}
        </Part>
        {report.weakest.length > 0 && (
          <Part title={copy.weakest}>
            <div className="divide-y divide-hairline">
              {report.weakest.map((weak, index) => {
                const note = at('weak')[index];
                return (
                  <Note
                    key={note.number}
                    debateId={debate.id}
                    lang={lang}
                    note={note}
                    heading={criterionName(debate.mode, weak.criterion)}
                    suggestion={weak.stronger_version}
                  >
                    <p>{weak.weakness}</p>
                    <p className="mt-2">
                      <span className="font-medium text-text">{copy.matters}.</span> {weak.why_it_matters}
                    </p>
                  </Note>
                );
              })}
            </div>
          </Part>
        )}
        {evaluation.discussion && <Moved discussion={evaluation.discussion} lang={lang} />}
        {debate.mode !== 'solo' && <Rounds evaluation={evaluation} turns={turns} lang={lang} />}
        <Criteria evaluation={evaluation} lang={lang} />
        <Comparison evaluation={evaluation} />
        <Part title={copy.missing}>
          <List title={copy.perspectives} items={report.missing_perspectives} />
          <List title={copy.counterarguments} items={report.missed_counterarguments} />
          {report.missing_perspectives.length + report.missed_counterarguments.length === 0 && (
            <p className="text-16 text-muted">{copy.nothingMissing}</p>
          )}
        </Part>
        <Part title={copy.support}>
          <p className="text-16 text-muted">{report.needs_support.length ? copy.supportText : copy.noSupport}</p>
          <ul className="mt-2 divide-y divide-hairline">
            {at('support').map((note) => (
              <li key={note.number} id={`note-${note.number}`} className="flex scroll-mt-24 items-center gap-3 py-2">
                <Number note={note} />
                <span lang={lang} className="min-w-0 grow text-16">
                  “{note.quote.text}”
                </span>
                <Place debateId={debate.id} note={note} />
              </li>
            ))}
          </ul>
        </Part>
        <Part title={copy.slips}>
          {report.reasoning_slips.length === 0 && <p className="text-16 text-muted">{copy.noSlips}</p>}
          <div className="divide-y divide-hairline">
            {report.reasoning_slips.map((slip, index) => {
              const note = at('slip')[index];
              return (
                <Note
                  key={note.number}
                  debateId={debate.id}
                  lang={lang}
                  note={note}
                  heading={copy.slipNames[slip.type] ?? slip.type}
                >
                  <p>{slip.explanation}</p>
                </Note>
              );
            })}
          </div>
        </Part>
      </div>
      <div className="flex min-w-0 flex-col gap-10">
        <Transcript debate={debate} lines={lines} notes={notes} />
        <Facts debate={debate} evaluation={evaluation} />
        <Fairness debateId={debate.id} feedback={evaluation.feedback} />
      </div>
    </div>
  );
}

/** Scoring did not work out. Nothing is lost, and it is tried again by itself (FAIL-05). */
function NotReady({ debate, evaluation }) {
  const navigate = useNavigate();
  const queries = useQueryClient();
  const work = useWork();
  const [sent, setSent] = useState(false);
  const retry = async () => {
    if (!(await work.post('retry', `/debates/${debate.id}/evaluation/retry`))) return;
    setSent(true);
    await queries.invalidateQueries({ queryKey: ['debates', debate.id] });
    navigate(`/app/debate/${debate.id}`, { replace: true });
  };
  return (
    <Surface className="flex max-w-measure flex-col items-start gap-4 p-6 sm:p-8">
      <h2 className="display text-24">{copy.failed}</h2>
      <p className="text-16 text-muted">{copy.failedText}</p>
      {evaluation.next_retry_at && (
        <p className="text-16 text-muted">{fill(copy.failedNext, { time: dayAndTime(evaluation.next_retry_at) })}</p>
      )}
      <FormError>{work.error && errorText(work.error)}</FormError>
      {evaluation.retries_left > 0 ? (
        <Button loading={work.busy !== '' || sent} loadingLabel={copy.working} onClick={() => void retry()}>
          {copy.retry}
        </Button>
      ) : (
        <p className="text-16">{copy.retriesNone}</p>
      )}
    </Surface>
  );
}

export default function ReportPage() {
  const { id = '' } = useParams();
  const { query, debate } = useReport(id);
  const queries = useQueryClient();
  const opened = query.data !== undefined;
  useEffect(() => {
    if (!opened) return;
    // Opening it settles the message about it, and home has something else to suggest.
    void queries.invalidateQueries({ queryKey: ['notifications'] });
    void queries.invalidateQueries({ queryKey: ['dashboard'] });
  }, [opened, queries]);
  const gone = debate.error?.code === 'NOT_FOUND';
  if (debate.data && !debate.data.ended_at) return <Navigate to={`/app/debate/${id}`} replace />;
  return (
    <div className="page-x pb-16 pt-4">
      <Link to="/app/history" className="link inline-flex min-h-touch items-center text-14 print:hidden">
        {copy.back}
      </Link>
      {gone ? (
        <EmptyState
          as="h1"
          title={messages.frame.gone}
          text={messages.frame.goneText}
          action={<ActionLink to="/app/history">{copy.back}</ActionLink>}
        />
      ) : (
        <Loaded query={query}>
          {(data) => {
            const { evaluation } = data;
            if (evaluation.status !== 'failed' && !evaluation.report)
              return <Navigate to={`/app/debate/${id}`} replace />;
            return (
              <article>
                <div className="mb-8 mt-2 flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h1 className="text-14 text-muted">{copy.title}</h1>
                    <p lang={data.debate.language} className="display mt-1 max-w-measure text-title">
                      {data.debate.topic.title}
                    </p>
                    <p className="mt-3 text-14">
                      <SideBadge side={data.debate.user_position} label={app.sides[data.debate.user_position]} />
                    </p>
                  </div>
                  {evaluation.report && (
                    <Button variant="secondary" className="print:hidden" onClick={() => window.print()}>
                      {copy.print}
                    </Button>
                  )}
                </div>
                {evaluation.report ? <Report data={data} /> : <NotReady debate={data.debate} evaluation={evaluation} />}
              </article>
            );
          }}
        </Loaded>
      )}
    </div>
  );
}
