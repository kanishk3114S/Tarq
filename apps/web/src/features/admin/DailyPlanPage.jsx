import { useState } from 'react';
import { useRead } from '../../app/useRead.js';
import { AlertIcon, CheckIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { Dialog } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import copy from '../../messages/admin.en.json';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { Loaded } from '../settings/parts.jsx';
import { AdminPage } from './AdminPage.jsx';
import { useChange } from './useAdmin.js';

const { daily } = copy;
const KEY = ['admin', 'daily'];
/** A plain date belongs to no time zone. */
const dayName = (date) =>
  new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(date),
  );

/** Published topics to pick from. */
function Picker({ date, busy, onPick, onClose }) {
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  const query = useRead(
    ['admin', 'topics', 'published', asked],
    `/admin/topics?${new URLSearchParams({ status: 'active', limit: '20', ...(asked && { q: asked }) })}`,
  );
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={fill(daily.pick, { date: dayName(date) })}
      description={daily.pickText}
      closeLabel={publicMessages.common.close}
    >
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setAsked(text.trim());
        }}
        className="mt-6 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]"
      >
        <Input
          label={daily.search}
          type="search"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <Button type="submit" variant="secondary">
          {daily.find}
        </Button>
      </form>
      <div className="mt-5">
        <Loaded query={query}>
          {({ topics }) =>
            topics.length ? (
              <ul className="flex flex-col divide-y divide-hairline">
                {topics.map((topic) => (
                  <li key={topic.id} className="flex items-center justify-between gap-4 py-3">
                    <span className="min-w-0">
                      <span className="block text-16">{topic.titles.en}</span>
                      <span className="block text-14 text-muted">{messages.categories[topic.category]}</span>
                    </span>
                    <Button
                      variant="secondary"
                      loading={busy === topic.id}
                      aria-label={`${daily.use}: ${topic.titles.en}`}
                      onClick={() => onPick(topic.id)}
                    >
                      {daily.use}
                    </Button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-16 text-muted">{daily.none}</p>
            )
          }
        </Loaded>
      </div>
    </Dialog>
  );
}

/** How far the plan reaches, in words. */
function Coverage({ days }) {
  const open = days.filter(({ topic }) => topic?.status !== 'active').length;
  const Icon = open ? AlertIcon : CheckIcon;
  const text = open === 0 ? daily.full : open === 1 ? daily.gaps.one : daily.gaps.many;
  return (
    <p role="status" className="flex items-start gap-3 text-16">
      <Icon className={`mt-1 size-4 shrink-0 ${open ? 'text-warn' : 'text-good'}`} />
      {fill(text, { count: open, all: days.length })}
    </p>
  );
}

function Plan({ days }) {
  const change = useChange(KEY);
  const toast = useToast();
  const [picking, setPicking] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState('');
  const save = async (date, topicId) => {
    setBusy(topicId ?? date);
    try {
      await change('PUT', `/admin/daily/${date}`, { topic_id: topicId }, daily.saved);
      setPicking(null);
    } catch (error) {
      toast({ tone: 'bad', title: errorText(error) });
    }
    setBusy('');
  };
  return (
    <>
      <Coverage days={days} />
      <Surface as="ol" className="mt-5 flex flex-col divide-y divide-hairline px-5 sm:px-7">
        {days.map(({ date, topic }) => (
          <li key={date} className="grid items-center gap-x-6 gap-y-2 py-4 md:grid-cols-[10rem_minmax(0,1fr)_auto]">
            <time dateTime={date} className="text-14 text-muted">
              {dayName(date)}
            </time>
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              {topic ? (
                <span className="text-16 font-medium">{topic.titles.en}</span>
              ) : (
                <Badge tone="warn">{daily.empty}</Badge>
              )}
              {topic && topic.status !== 'active' && <Badge tone="warn">{daily.retired}</Badge>}
            </div>
            <div className="-ml-5 flex flex-wrap md:ml-0">
              {topic && (
                <Button
                  variant="ghost"
                  loading={busy === date}
                  loadingLabel={copy.common.saving}
                  aria-label={`${daily.clear}: ${dayName(date)}`}
                  onClick={() => save(date, null)}
                >
                  {daily.clear}
                </Button>
              )}
              <Button
                variant="ghost"
                aria-label={`${topic ? daily.change : daily.choose}: ${dayName(date)}`}
                onClick={() => setPicking(date)}
              >
                {topic ? daily.change : daily.choose}
              </Button>
            </div>
          </li>
        ))}
      </Surface>
      {picking && (
        <Picker date={picking} busy={busy} onPick={(id) => save(picking, id)} onClose={() => setPicking(null)} />
      )}
    </>
  );
}

function Daily() {
  return <Loaded query={useRead(KEY, '/admin/daily')}>{({ days }) => <Plan days={days} />}</Loaded>;
}

/** PRD 26 and STREAK-05: the topics of the coming days, with a warning where nobody planned one. */
export default function DailyPlanPage() {
  return (
    <AdminPage area="daily" title={daily.title} text={daily.text}>
      {() => <Daily />}
    </AdminPage>
  );
}
