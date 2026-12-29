import { Link } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useRead } from '../../app/useRead.js';
import { CheckIcon } from '../../components/icons.jsx';
import { Skeleton } from '../../components/ui/display.jsx';
import { SideLight, Surface } from '../../components/ui/InteractiveSurface.jsx';
import { useSession } from '../../app/session-context.js';
import { cx } from '../../lib/cx.js';
import { fill, longDate } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/insights.en.json';
import { Loaded } from '../settings/parts.jsx';
import { StreakLine } from './StreakLine.jsx';
import { calendarOf } from './calendar.js';

const { daily: copy } = messages;
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const dayOf = (date) => new Date(`${date}T00:00:00Z`);

/** One topic for everybody, any mode and any side (PRD 24.1). */
function Challenge({ topic, date, debateId }) {
  const { user } = useSession();
  if (!topic) {
    return (
      <Surface as="section" className="flex flex-col items-start gap-4 p-6 sm:p-8">
        <h2 className="display text-24">{copy.none}</h2>
        <p className="max-w-measure text-16 text-muted">{copy.noneText}</p>
        <ActionLink to="/app/debate/new">{copy.other}</ActionLink>
      </Surface>
    );
  }
  const lang = topic.titles[user.debate_language] ? user.debate_language : 'en';
  const background = topic.background?.[lang];
  return (
    <Surface as="section" aria-labelledby="topic" className="overflow-hidden p-6 sm:p-8">
      <SideLight side="explore" />
      <p className="flex flex-wrap gap-x-4 text-14 text-muted">
        <time dateTime={date}>{longDate(dayOf(date))}</time>
        <span>{app.categories[topic.category]}</span>
      </p>
      <h2 id="topic" lang={lang} className="display mt-3 max-w-measure text-28 sm:text-title">
        {topic.titles[lang]}
      </h2>
      {background && (
        <p lang={lang} className="mt-3 max-w-measure text-16 text-muted">
          {background}
        </p>
      )}
      {debateId ? (
        <div className="mt-6 flex flex-col items-start gap-3">
          <p className="flex items-center gap-2 text-18">
            <CheckIcon className="size-5 shrink-0 text-good" />
            {copy.done}
          </p>
          <ActionLink to={`/app/debate/${debateId}`} variant="secondary">
            {copy.see}
          </ActionLink>
        </div>
      ) : (
        <div className="mt-6 flex flex-col items-start gap-3">
          <ActionLink to={`/app/debate/new?topic=${topic.id}`}>{copy.take}</ActionLink>
          <p className="max-w-measure text-14 text-muted">{copy.takeText}</p>
        </div>
      )}
    </Surface>
  );
}

/** Five whole weeks. A practised day has a filled mark with a tick, so colour alone says nothing (A11Y-05). */
function Calendar({ days, today }) {
  const cells = calendarOf(days, today);
  return (
    <div className="mt-5">
      <p className="sr-only">{fill(copy.calendar, { count: days.length, total: cells.length })}</p>
      <div aria-hidden="true" className="grid max-w-turn grid-cols-7 gap-2">
        {cells.slice(0, 7).map(({ date }) => (
          <span key={`name-${date}`} className="text-center text-12 text-muted">
            {weekday.format(dayOf(date))}
          </span>
        ))}
        {cells.map(({ date, done, isToday }) => (
          <span
            key={date}
            title={longDate(dayOf(date))}
            className={cx(
              'flex aspect-square items-center justify-center rounded-control text-12',
              done ? 'bg-text text-canvas' : 'border border-hairline text-muted',
              isToday && 'outline-2 outline-offset-2 outline-line-strong',
            )}
          >
            {done ? <CheckIcon className="size-4" /> : Number(date.slice(8))}
          </span>
        ))}
      </div>
    </div>
  );
}

function Streak({ streak, days, today }) {
  return (
    <Surface as="section" aria-labelledby="streak" className="p-6">
      <h2 id="streak" className="display text-24">
        {copy.streak}
      </h2>
      <StreakLine streak={streak} />
      <Calendar days={days} today={today} />
      <dl className="mt-6 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1 text-14">
        <dt className="text-muted">{copy.best}</dt>
        <dd className="tabular">{fill(streak.best === 1 ? copy.day : copy.days, { count: streak.best })}</dd>
        <dt className="text-muted">{copy.freezes}</dt>
        <dd className="tabular">{fill(copy.freezesOf, { count: streak.freezes })}</dd>
      </dl>
      <p className="mt-3 text-14 text-muted">{copy.freezeText}</p>
    </Surface>
  );
}

/** What practice has led to. Never a score by itself, and never compared with anybody (PRD 24.3). */
function Achievements({ rows }) {
  const reached = rows.filter(({ unlocked_at: at }) => at).length;
  return (
    <section aria-labelledby="achievements">
      <h2 id="achievements" className="display text-24">
        {copy.achievements}
      </h2>
      <p className="mt-1 text-14 text-muted">{fill(copy.reached, { count: reached, total: rows.length })}</p>
      <ul className="mt-4 grid gap-x-10 sm:grid-cols-2">
        {rows.map(({ code, unlocked_at: at }) => (
          <li key={code} className="flex gap-4 border-t border-hairline py-4">
            <span
              aria-hidden="true"
              className={cx(
                'mt-1 inline-flex size-6 shrink-0 items-center justify-center rounded-full',
                at ? 'bg-text text-canvas' : 'border border-dashed border-line-strong',
              )}
            >
              {at && <CheckIcon className="size-4" />}
            </span>
            <div className="min-w-0">
              <h3 className={cx('text-16', at ? 'font-medium' : 'text-muted')}>{copy.codes[code].name}</h3>
              <p className="text-14 text-muted">{copy.codes[code].text}</p>
              <p className="mt-1 text-12 text-muted">{at ? fill(copy.on, { date: longDate(at) }) : copy.notYet}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

const waiting = (
  <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
    <Skeleton className="h-figure w-full" />
    <Skeleton className="h-figure-lg w-full" />
  </div>
);

export default function DailyPage() {
  const today = useRead(['daily'], '/daily');
  const achievements = useRead(['achievements'], '/achievements');
  return (
    <div className="page-x py-8">
      <Link to="/app" className="link inline-flex min-h-touch items-center text-14">
        {copy.back}
      </Link>
      <h1 className="display mt-2 text-title">{copy.title}</h1>
      <div className="mt-6 flex flex-col gap-12 md:mt-8">
        <Loaded query={today} skeleton={waiting}>
          {({ date, topic, debate_id: debateId, streak, days }) => (
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
              <Challenge topic={topic} date={date} debateId={debateId} />
              <Streak streak={streak} days={days} today={date} />
            </div>
          )}
        </Loaded>
        <Loaded query={achievements}>{({ achievements: rows }) => <Achievements rows={rows} />}</Loaded>
      </div>
    </div>
  );
}
