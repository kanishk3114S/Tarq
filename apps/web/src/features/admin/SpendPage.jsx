import { useState } from 'react';
import { useRead } from '../../app/useRead.js';
import { AlertIcon, CheckIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { SegmentedControl } from '../../components/ui/choices.jsx';
import { Stat } from '../../components/ui/display.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { counted, fill, longDate } from '../../lib/format.js';
import { useForm } from '../../lib/form.js';
import copy from '../../messages/admin.en.json';
import { Group, Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { AskReason } from './AskReason.jsx';
import { Table } from './Table.jsx';
import { rupees } from './money.js';
import { useChange } from './useAdmin.js';

const { spend: words, common } = copy;
const KEY = ['admin', 'spend'];
const MOST = 1_000_000;
const amount = (value) =>
  value.trim() === '' || (/^\d{1,7}(\.\d{1,2})?$/.test(value.trim()) && Number(value) <= MOST)
    ? undefined
    : words.invalid;
const asNumber = (value) => (value.trim() === '' ? null : Number(value));

/** How much of the daily limit is used, with the words beside the bar (PRD 56.3). */
function DailyLimit({ stage, ratio, spent, cap }) {
  const isGood = stage === 'normal';
  const Icon = isGood ? CheckIcon : AlertIcon;
  return (
    <Group title={cap === null ? words.noCapTitle : words.stages[stage]}>
      {cap === null ? (
        <p className="text-16 text-muted">{words.noCap}</p>
      ) : (
        <div>
          <p className="flex items-center gap-3 text-16">
            <Icon className={`size-5 shrink-0 ${isGood ? 'text-good' : 'text-warn'}`} />
            {fill(words.used, { spent: rupees(spent), cap: rupees(cap) })}
          </p>
          <progress
            className="steps-bar mt-4 h-2 w-full"
            max={1}
            value={Math.min(1, ratio)}
            aria-label={words.stages[stage]}
          />
        </div>
      )}
    </Group>
  );
}

const rowOf = (key, name, { cost_inr: cost, calls, unpriced }) => ({
  key,
  name,
  note: unpriced ? fill(common.unpriced, { count: unpriced }) : undefined,
  values: [rupees(cost), calls],
});

function Period({ part }) {
  const numbers = [words.columns.cost, words.columns.calls];
  if (!part.total.calls) return <p className="text-16 text-muted">{words.nothing}</p>;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <Table
        caption={words.provider}
        columns={[words.provider, ...numbers]}
        rows={[
          ...part.providers.map((item) => rowOf(item.provider, item.provider, item)),
          rowOf('total', words.total, part.total),
        ]}
      />
      <Table
        caption={words.mode}
        columns={[words.mode, ...numbers]}
        rows={part.modes.map((item) => rowOf(item.mode, words.modes[item.mode], item))}
      />
      <section className="panel rim p-5 sm:p-7 lg:col-span-2">
        <h2 className="display text-24">{words.people}</h2>
        <p className="mt-1 text-14 text-muted">{counted(words.peopleCount, part.people.count)}</p>
        <dl className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {part.people.percentiles.map(({ share, cost_inr: cost }) => (
            <Stat key={share} label={words.percentile[share]} value={rupees(cost)} />
          ))}
          <Stat label={words.highest} value={rupees(part.people.highest_inr)} />
        </dl>
      </section>
    </div>
  );
}

function Limits({ caps }) {
  const change = useChange(KEY);
  const [asking, setAsking] = useState(false);
  const text = (value) => (value === null ? '' : String(value));
  const { values, field, form } = useForm({
    initial: { ceiling: text(caps.per_debate_ceiling_inr), daily: text(caps.global_daily_cap_inr) },
    rules: { ceiling: amount, daily: amount },
    onSubmit: async () => setAsking(true),
  });
  return (
    <Group title={words.limits} text={words.limitsText}>
      <form {...form} className="flex flex-col gap-6">
        <div className="grid items-start gap-5 sm:grid-cols-2">
          <Input {...field('ceiling')} label={words.ceiling} inputMode="decimal" autoComplete="off" />
          <Input {...field('daily')} label={words.daily} inputMode="decimal" autoComplete="off" />
        </div>
        <div>
          <Button type="submit" variant="secondary">
            {words.save}
          </Button>
        </div>
      </form>
      {asking && (
        <AskReason
          open
          title={words.ask.title}
          text={words.ask.text}
          action={words.save}
          onClose={() => setAsking(false)}
          onSend={async (reason) => {
            const body = {
              per_debate_ceiling_inr: asNumber(values.ceiling),
              global_daily_cap_inr: asNumber(values.daily),
              reason,
            };
            await change('PUT', '/admin/spend/caps', body, words.saved);
            setAsking(false);
          }}
        />
      )}
    </Group>
  );
}

function Spend() {
  const [period, setPeriod] = useState('today');
  return (
    <Loaded query={useRead(KEY, '/admin/spend')}>
      {(data) => (
        <div className="flex flex-col gap-8">
          <p className="-mt-4 max-w-measure text-16 text-muted">
            {fill(words.text, { date: longDate(data.prices_checked_on), rate: data.inr_per_usd })}
          </p>
          <DailyLimit
            stage={data.stage}
            ratio={data.used_ratio}
            spent={data.today.total.cost_inr}
            cap={data.caps.global_daily_cap_inr}
          />
          <div className="flex flex-col gap-5">
            <div className="max-w-narrow">
              <SegmentedControl
                label={words.title}
                hideLabel
                options={['today', 'month'].map((value) => ({ value, label: words[value] }))}
                value={period}
                onChange={setPeriod}
              />
            </div>
            <div key={period} className="enter-fade">
              <Period part={data[period]} />
            </div>
          </div>
          <Limits caps={data.caps} />
        </div>
      )}
    </Loaded>
  );
}

export default function SpendPage() {
  return (
    <AdminPage area="spend" title={words.title}>
      {() => <Spend />}
    </AdminPage>
  );
}
