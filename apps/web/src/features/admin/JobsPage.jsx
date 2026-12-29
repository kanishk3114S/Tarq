import { useState } from 'react';
import { useRead } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { EmptyState } from '../../components/ui/display.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { counted, dayAndTime, fill } from '../../lib/format.js';
import copy from '../../messages/admin.en.json';
import { Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { AskReason } from './AskReason.jsx';
import { Table } from './Table.jsx';
import { useChange } from './useAdmin.js';

const { jobs: words } = copy;
const KEY = ['admin', 'jobs'];

function Job({ job }) {
  const change = useChange(KEY);
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const target = { queue: job.queue, id: job.id };
  const retry = async () => {
    setBusy(true);
    try {
      await change('POST', '/admin/jobs/retry', target, words.retried);
    } catch (error) {
      toast({ tone: 'bad', title: errorText(error) });
      setBusy(false);
    }
  };
  return (
    <Surface as="li" className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4 p-5 sm:p-6">
      <div className="min-w-0 grow basis-figure">
        <p className="text-18 font-medium">{words.queue[job.queue]}</p>
        <p className="tabular mt-1 text-14 break-words text-bad">{job.code}</p>
        <p className="mt-2 flex flex-wrap gap-x-4 text-14 text-muted">
          <span>{counted(words.attempts, job.attempts)}</span>
          {job.failed_at && <time dateTime={job.failed_at}>{dayAndTime(job.failed_at)}</time>}
        </p>
        <p className="mt-2 text-12 break-all text-muted">
          {job.resource_id && <span className="block">{fill(words.resource, { id: job.resource_id })}</span>}
          {job.request_id && <span className="block">{fill(words.request, { id: job.request_id })}</span>}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" loading={busy} loadingLabel={words.retrying} onClick={retry}>
          {words.retry}
        </Button>
        <Button variant="ghost" onClick={() => setAsking(true)}>
          {words.discard}
        </Button>
      </div>
      {asking && (
        <AskReason
          open
          destructive
          title={words.ask.title}
          text={words.ask.text}
          action={words.discard}
          onClose={() => setAsking(false)}
          onSend={(reason) => change('POST', '/admin/jobs/discard', { ...target, reason }, words.discarded)}
        />
      )}
    </Surface>
  );
}

const COLUMNS = ['waiting', 'active', 'failed'];

function Jobs() {
  const query = useRead(KEY, '/admin/jobs', { refetchInterval: 15_000 });
  return (
    <Loaded query={query}>
      {({ kept_days: days, queues, jobs }) => (
        <>
          <p className="-mt-4 max-w-measure text-16 text-muted">{fill(words.text, { days })}</p>
          <div className="mt-6">
            <Table
              caption={words.queues}
              columns={[words.columns.queue, ...COLUMNS.map((name) => words.columns[name])]}
              rows={queues.map((queue) => ({
                key: queue.name,
                name: words.queue[queue.name],
                values: [queue.waiting + queue.delayed, queue.active, queue.failed],
              }))}
            />
          </div>
          <h2 className="display mt-10 text-24">{words.list}</h2>
          <div className="mt-4">
            {jobs.length ? (
              <ul className="flex flex-col gap-3">
                {jobs.map((job) => (
                  <Job key={`${job.queue}:${job.id}`} job={job} />
                ))}
              </ul>
            ) : (
              <EmptyState as="h3" title={words.empty} text={words.emptyText} />
            )}
          </div>
        </>
      )}
    </Loaded>
  );
}

export default function JobsPage() {
  return (
    <AdminPage area="jobs" title={words.title}>
      {() => <Jobs />}
    </AdminPage>
  );
}
