import { useState } from 'react';
import { Button } from '../../components/ui/Button.jsx';
import { ErrorState, ProgressStages } from '../../components/ui/display.jsx';
import { SegmentedControl } from '../../components/ui/choices.jsx';
import { fill } from '../../lib/format.js';
import dev from '../../messages/dev.en.json';
import messages from '../../messages/en.json';
import { useSkeletonRun } from './useSkeletonRun.js';

const { skeleton: copy } = dev;
const { common } = messages;

export default function SkeletonPage() {
  const { run, start, drop } = useSkeletonRun();
  const [pace, setPace] = useState('normal');
  const { sentences, error, done } = run;
  const running = Boolean(run.job) && !done && !error;
  const writing = Boolean(run.stage) || sentences.length > 0;
  const stages = [
    { key: 'queued', label: copy.queued, state: writing || done ? 'done' : error ? 'failed' : 'current' },
    {
      key: 'generating',
      label: copy.generating,
      state: done ? 'done' : error ? (writing ? 'failed' : 'waiting') : writing ? 'current' : 'waiting',
    },
  ];
  return (
    <div className="page-x py-12">
      <h1 className="display text-48">{copy.title}</h1>
      <p className="mt-4 max-w-measure text-18 text-muted">{copy.intro}</p>

      <div className="mt-8 flex flex-wrap items-end gap-4">
        <SegmentedControl
          label={copy.pace}
          value={pace}
          onChange={setPace}
          options={Object.entries(copy.paces).map(([value, label]) => ({ value, label }))}
        />
        <Button onClick={() => start(pace)} loading={run.starting} loadingLabel={copy.starting}>
          {copy.start}
        </Button>
        <Button variant="secondary" onClick={drop} disabled={!running}>
          {copy.drop}
        </Button>
      </div>

      <dl className="mt-8 grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-16">
        <dt className="text-muted">{copy.connection}</dt>
        <dd data-testid="connection" data-status={run.status}>
          <span role="status">{copy.status[run.status]}</span>
        </dd>
        <dt className="text-muted">{copy.jobId}</dt>
        <dd data-testid="job-id" className="tabular break-all text-14">
          {run.job ?? ''}
        </dd>
        <dt className="text-muted">{copy.requestId}</dt>
        <dd data-testid="request-id" className="tabular break-all text-14">
          {run.requestId ?? ''}
        </dd>
      </dl>

      {error && (
        <div className="mt-8">
          <ErrorState
            title={error.start ? copy.startFailedTitle : copy.failedTitle}
            text={error.lost ? copy.lost : error.start ? error.message : fill(copy.failedText, { code: error.code })}
            onRetry={() => start(pace)}
            retryLabel={common.retry}
            requestId={run.requestId}
            requestIdLabel={common.requestId}
          />
        </div>
      )}
      {run.job && (
        <section className="mt-8" aria-labelledby="stages">
          <h2 id="stages" className="mb-3 text-14 text-muted">
            {copy.stages}
          </h2>
          <ProgressStages label={copy.stages} stages={stages} stateLabels={copy.stageStates} />
        </section>
      )}

      <section className="mt-8" aria-labelledby="reply">
        <h2 id="reply" className="text-14 text-muted">
          {copy.reply}
        </h2>
        <div aria-live="polite" data-testid="reply" className="mt-2 max-w-measure text-18">
          {sentences.length ? (
            sentences.map(({ index, text }) => (
              <p key={index} data-index={index} className="enter-rise not-first:mt-2">
                {text}
              </p>
            ))
          ) : (
            <p className="text-muted">{copy.empty}</p>
          )}
          {done && <p className="mt-3 text-14 text-good">{copy.done}</p>}
        </div>
      </section>

      <section className="mt-8" aria-labelledby="events">
        <h2 id="events" className="text-14 text-muted">
          {copy.events}
        </h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-14" data-testid="events">
            <thead>
              <tr>
                {copy.eventColumns.map((column) => (
                  <th key={column} scope="col" className="border-b border-line-strong py-2 pr-4 font-normal text-muted">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {run.events.map(({ id, event, detail }, index) => (
                <tr key={index} className="border-b border-hairline align-top">
                  <td className="tabular whitespace-nowrap py-2 pr-4">{id}</td>
                  <td className="whitespace-nowrap py-2 pr-4">{event}</td>
                  <td className="py-2">{detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
