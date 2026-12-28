import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { usePages } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, EmptyState } from '../../components/ui/display.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { Input, Select } from '../../components/ui/Field.jsx';
import { errorText } from '../../lib/errors.js';
import { dayAndTime, fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { Loaded } from '../settings/parts.jsx';
import { AdminGate } from './StepUp.jsx';

const { admin: copy, categories, onboarding } = messages;
const TONES = { draft: 'warn', active: 'good', retired: 'neutral' };
export const StatusBadge = ({ status }) => (
  <span key={status} className="enter-pop inline-flex">
    <Badge tone={TONES[status]}>{copy.status[status]}</Badge>
  </span>
);

const NAMES = ['q', 'status', 'category'];
const any = (labels) => [
  { value: '', label: copy.filters.any },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];

function Filters({ active, onApply }) {
  const [values, setValues] = useState(() => Object.fromEntries(NAMES.map((name) => [name, active.get(name) ?? ''])));
  const field = (name) => ({
    value: values[name],
    onChange: (event) => setValues((all) => ({ ...all, [name]: event.target.value })),
  });
  return (
    <form
      role="search"
      aria-label={copy.filters.label}
      onSubmit={(event) => {
        event.preventDefault();
        onApply(new URLSearchParams(Object.entries(values).filter(([, value]) => value.trim())));
      }}
      className="glass rim grid items-end gap-4 rounded-panel p-5 shadow-panel sm:p-6 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
    >
      <Input {...field('q')} label={copy.filters.search} type="search" maxLength={100} />
      <Select {...field('status')} label={copy.filters.status} options={any(copy.status)} />
      <Select {...field('category')} label={copy.filters.category} options={any(categories)} />
      <Button type="submit" variant="secondary">
        {copy.filters.apply}
      </Button>
    </form>
  );
}

const Row = ({ topic }) => (
  <Surface as="li" className="lift flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-4">
    <div className="min-w-0 basis-figure grow">
      <Link
        to={`/admin/topics/${topic.id}`}
        className="text-18 font-medium before:absolute before:inset-0 before:rounded-panel"
      >
        {topic.titles.en}
      </Link>
      <p className="mt-1 flex flex-wrap gap-x-4 text-14 text-muted">
        <span>{categories[topic.category]}</span>
        <span>{onboarding.difficulties[topic.difficulty]}</span>
        <time dateTime={topic.updated_at}>{dayAndTime(topic.updated_at)}</time>
      </p>
    </div>
    <p className="flex flex-wrap gap-2">
      {topic.needs_native_review && <Badge>{copy.needsNative}</Badge>}
      <StatusBadge status={topic.status} />
    </p>
  </Surface>
);

function Topics({ access }) {
  const [params, setParams] = useSearchParams();
  const active = new URLSearchParams(
    NAMES.flatMap((name) => (params.get(name) ? [[name, params.get(name) ?? '']] : [])),
  );
  const query = usePages(['admin', 'topics'], '/admin/topics', active, 'topics');
  return (
    <div className="page-x py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="display text-title">{copy.title}</h1>
          <p className="text-14 text-muted">{fill(copy.openUntil, { time: dayAndTime(access.open_until) })}</p>
        </div>
        <ActionLink to="/admin/topics/new">{copy.new}</ActionLink>
      </div>
      <div className="mt-6">
        <Filters key={active.toString()} active={active} onApply={setParams} />
      </div>
      <Loaded query={query}>
        {() =>
          query.items.length ? (
            <ul aria-busy={query.isPlaceholderData} className="stagger mt-6 flex flex-col gap-3">
              {query.items.map((topic) => (
                <Row key={topic.id} topic={topic} />
              ))}
            </ul>
          ) : (
            <div className="mt-6">
              <EmptyState title={copy.empty.title} text={copy.empty.text} />
            </div>
          )
        }
      </Loaded>
      {query.isFetchNextPageError && (
        <p role="alert" className="mt-4 text-14 text-bad">
          {errorText(query.error)}
        </p>
      )}
      {query.hasNextPage && (
        <Button
          variant="secondary"
          className="mt-6"
          loading={query.isFetchingNextPage}
          loadingLabel={copy.loadingMore}
          onClick={() => query.fetchNextPage()}
        >
          {copy.more}
        </Button>
      )}
    </div>
  );
}

export default function TopicsPage() {
  return <AdminGate>{(access) => <Topics access={access} />}</AdminGate>;
}
