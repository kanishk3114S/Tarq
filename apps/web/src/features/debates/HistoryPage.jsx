import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { usePages } from '../../app/useRead.js';
import { TrashIcon } from '../../components/icons.jsx';
import { Button, IconButton } from '../../components/ui/Button.jsx';
import { EmptyState, Skeleton } from '../../components/ui/display.jsx';
import { Input, Select } from '../../components/ui/Field.jsx';
import { ConfirmDestructive } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText, fieldErrors } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { Loaded } from '../settings/parts.jsx';
import { DebateRow } from './DebateRow.jsx';
import { useDeleteDebate } from './useDebateActions.js';

const { history: copy, debate: words, common, modes, debates, categories } = messages;
const FILTERS = ['q', 'mode', 'status', 'category', 'from', 'to', 'score_min', 'score_max'];
const LATER = FILTERS.slice(3);
const RUNNING = ['active', 'paused', 'ending', 'evaluating'];
const any = (labels) => [
  { value: '', label: copy.any },
  ...Object.entries(labels).map(([value, label]) => ({ value, label })),
];

/** What the address asks for. Anything else in it is ignored. */
const filtersIn = (params) =>
  new URLSearchParams(FILTERS.flatMap((name) => (params.get(name) ? [[name, params.get(name) ?? '']] : [])));

/** The filters live in the address, so a view can be kept, shared and gone back to (HIST-02). */
function Filters({ active, problems, onApply }) {
  const [values, setValues] = useState(() => Object.fromEntries(FILTERS.map((name) => [name, active.get(name) ?? ''])));
  const [open, setOpen] = useState(() => LATER.some((name) => active.has(name)));
  const set = (name, value) => setValues((all) => ({ ...all, [name]: value }));
  const field = (name, label) => ({
    label,
    value: values[name],
    error: problems[name],
    onChange: (event) => set(name, event.target.value),
  });
  return (
    <form
      role="search"
      aria-label={copy.filters}
      onSubmit={(event) => {
        event.preventDefault();
        onApply(new URLSearchParams(Object.entries(values).filter(([, value]) => value.trim())));
      }}
      className="flex flex-col gap-4 border-b border-hairline pb-6"
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="sm:col-span-2 lg:col-span-1">
          <Input {...field('q', copy.search)} type="search" maxLength={100} />
        </div>
        <Select {...field('mode', copy.mode)} options={any(modes)} />
        <Select {...field('status', copy.status)} options={any(debates.status)} />
      </div>
      {open && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
          <div className="col-span-2 lg:col-span-1">
            <Select {...field('category', copy.category)} options={any(categories)} />
          </div>
          <Input {...field('from', copy.from)} type="date" />
          <Input {...field('to', copy.to)} type="date" />
          <Input {...field('score_min', copy.min)} type="number" min={0} max={100} inputMode="numeric" />
          <Input {...field('score_max', copy.max)} type="number" min={0} max={100} inputMode="numeric" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="secondary">
          {copy.apply}
        </Button>
        {!open && (
          <Button variant="ghost" onClick={() => setOpen(true)}>
            {copy.moreFilters}
          </Button>
        )}
        {active.size > 0 && (
          <Button variant="ghost" onClick={() => onApply(new URLSearchParams())}>
            {copy.clear}
          </Button>
        )}
      </div>
    </form>
  );
}

function Debates({ query, filtered, onClear }) {
  const toast = useToast();
  const remove = useDeleteDebate();
  const [asking, setAsking] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  if (!query.items.length)
    return filtered ? (
      <EmptyState
        title={copy.none.title}
        text={copy.none.text}
        action={<Button onClick={onClear}>{copy.clear}</Button>}
      />
    ) : (
      <EmptyState
        title={copy.empty.title}
        text={copy.empty.text}
        action={<ActionLink to="/app/debate/new">{copy.empty.action}</ActionLink>}
      />
    );
  const confirm = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await remove(asking);
    } catch (error) {
      toast({ tone: 'bad', title: errorText(error) });
    }
    setBusy(false);
    setAsking(null);
  };
  return (
    <>
      <h2 className="sr-only">{copy.list}</h2>
      <ul aria-busy={query.isPlaceholderData}>
        {query.items.map((debate) => (
          <DebateRow
            key={debate.id}
            debate={debate}
            aside={
              !RUNNING.includes(debate.status) && (
                <IconButton
                  label={fill(copy.deleteLabel, { topic: debate.topic.title })}
                  onClick={() => setAsking(debate.id)}
                >
                  <TrashIcon className="size-5" />
                </IconButton>
              )
            }
          />
        ))}
      </ul>
      {query.isFetchNextPageError && (
        <p role="alert" className="mt-4 text-14 text-bad">
          {copy.moreFailed} {errorText(query.error)}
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
      {asking && (
        <ConfirmDestructive
          open
          onOpenChange={() => setAsking(null)}
          title={words.deleteTitle}
          description={words.deleteText}
          confirmLabel={words.delete}
          cancelLabel={common.cancel}
          loading={busy}
          loadingLabel={words.deleting}
          onConfirm={confirm}
        />
      )}
    </>
  );
}

const waiting = (
  <div className="flex flex-col gap-4">
    {[1, 2, 3, 4].map((row) => (
      <Skeleton key={row} className="h-16 w-full" />
    ))}
  </div>
);

/** Every debate of this person (PRD 21). */
export default function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const active = filtersIn(params);
  const query = usePages(['debates', 'list'], '/debates', active, 'debates');
  const problems = query.error?.code === 'VALIDATION_ERROR' ? fieldErrors(query.error) : {};
  return (
    <div className="page-x py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="display text-title">{copy.title}</h1>
        <ActionLink to="/app/debate/new">{copy.new}</ActionLink>
      </div>
      <div className="mt-6">
        <Filters key={active.toString()} active={active} problems={problems} onApply={(next) => setParams(next)} />
      </div>
      <div className="mt-4">
        <Loaded query={query} skeleton={waiting}>
          {() => <Debates query={query} filtered={active.size > 0} onClear={() => setParams(new URLSearchParams())} />}
        </Loaded>
      </div>
    </div>
  );
}
