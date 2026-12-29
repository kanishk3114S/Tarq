import { useState } from 'react';
import { useRead } from '../../app/useRead.js';
import { AlertIcon, CheckIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { fill } from '../../lib/format.js';
import copy from '../../messages/admin.en.json';
import { Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { AskReason } from './AskReason.jsx';
import { useChange } from './useAdmin.js';

const { evaluator: words } = copy;
const KEY = ['admin', 'evaluator'];
const TONES = { draft: 'warn', active: 'good', retired: 'neutral' };
const number = (value) => String(Math.round(value * 1000) / 1000);
const inWords = (key) => key.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());

const GATE = {
  true: [CheckIcon, 'text-good', words.passed],
  false: [AlertIcon, 'text-bad', words.failed],
  null: [AlertIcon, 'text-warn', words.unknown],
};

function Calibration({ report }) {
  if (!report) return <p className="text-14 text-muted">{words.notCalibrated}</p>;
  return (
    <div>
      <p className="text-14 text-muted">{fill(words.run, { items: report.items, runs: report.runs_per_item })}</p>
      <ul className="mt-2 flex flex-col divide-y divide-hairline">
        {report.gates.map(({ key, value, limit, passed }) => {
          const [Icon, tone, text] = GATE[String(passed)];
          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-14">
              <span>
                {inWords(key)}
                <span className="block text-12 text-muted">{fill(words.gate, { limit: number(limit) })}</span>
              </span>
              <span className="flex items-center gap-3">
                {value !== null && <span className="tabular">{number(value)}</span>}
                <span className={`inline-flex items-center gap-2 ${tone}`}>
                  <Icon className="size-4" />
                  {text}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const canActivate = ({ status, can_run: canRun, activated_at: before, calibration }) =>
  status !== 'active' && canRun && (before !== null || calibration?.gates.every(({ passed }) => passed === true));

function Version({ version, onAsk }) {
  const { status, calibration } = version;
  return (
    <Surface as="li" className="flex flex-col items-stretch gap-5 p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="tabular min-w-0 text-16 font-medium break-all">{version.id}</h2>
        <p className="flex flex-wrap gap-2">
          {version.in_use && <Badge tone="good">{words.inUse}</Badge>}
          <Badge tone={TONES[status]}>{words.status[status]}</Badge>
        </p>
      </div>
      <dl className="grid gap-x-6 gap-y-3 text-14 sm:grid-cols-2">
        <div>
          <dt className="text-muted">{words.model}</dt>
          <dd className="break-words">
            {version.provider}, {version.model}
          </dd>
        </div>
        <div>
          <dt className="text-muted">{words.noise}</dt>
          <dd>{fill(words.points, { count: version.noise_band })}</dd>
        </div>
      </dl>
      <Calibration report={calibration} />
      {canActivate(version) ? (
        <div>
          <Button variant="secondary" onClick={() => onAsk(version)}>
            {version.activated_at ? words.back : words.activate}
          </Button>
        </div>
      ) : (
        status !== 'active' && <p className="text-14 text-muted">{version.can_run ? words.needs : words.cannotRun}</p>
      )}
    </Surface>
  );
}

function Versions({ data }) {
  const change = useChange(KEY);
  const [asking, setAsking] = useState(/** @type {any} */ (null));
  return (
    <>
      {!data.in_use_is_active && (
        <p role="status" className="mb-5 flex max-w-measure items-start gap-3 text-16">
          <AlertIcon className="mt-1 size-5 shrink-0 text-warn" />
          {words.notActive}
        </p>
      )}
      <ul className="flex flex-col gap-4">
        {data.versions.map((version) => (
          <Version key={version.id} version={version} onAsk={setAsking} />
        ))}
      </ul>
      {asking && (
        <AskReason
          open
          title={words.ask.title}
          text={words.ask.text}
          action={asking.activated_at ? words.back : words.activate}
          onClose={() => setAsking(null)}
          onSend={async (reason) => {
            await change('POST', '/admin/evaluator/activate', { version: asking.id, reason }, words.done);
            setAsking(null);
          }}
        />
      )}
    </>
  );
}

function Read() {
  return <Loaded query={useRead(KEY, '/admin/evaluator')}>{(data) => <Versions data={data} />}</Loaded>;
}

export default function EvaluatorPage() {
  return (
    <AdminPage area="evaluator" title={words.title} text={words.text} narrow>
      {() => <Read />}
    </AdminPage>
  );
}
