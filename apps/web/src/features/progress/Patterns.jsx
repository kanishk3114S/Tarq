import { useId } from 'react';
import { Link } from 'react-router';
import { fill, longDate } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/insights.en.json';
import { Fold } from '../debates/Fold.jsx';

const { progress: copy } = messages;
const LABELS = {
  modes: app.modes,
  categories: app.categories,
  languages: app.onboarding.languages,
  sides: app.sides,
};

/** A part of the page with its heading. */
export function Part({ title, text, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="display text-24">
        {title}
      </h2>
      {text && <p className="mt-1 max-w-measure text-14 text-muted">{text}</p>}
      {children}
    </section>
  );
}

/** A name from the judge that has no words of ours is shown as it came, readable. @param {string} type */
export const weaknessName = (type) => {
  if (Object.hasOwn(copy.weaknesses, type)) return copy.weaknesses[type];
  const words = type.replaceAll('_', ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** As many as it takes to come back. The others are one tap away. */
const NEWEST = 3;
const Reports = ({ reports }) => (
  <ul className="flex min-w-0 flex-col">
    {reports.map(({ debate_id: id, title }) => (
      <li key={id}>
        <Link to={`/app/debate/${id}/report`} className="link inline-flex min-h-touch items-center text-14 break-words">
          {title}
        </Link>
      </li>
    ))}
  </ul>
);

/** The same weakness in three or more of the last ten reports, with the way to each of them. */
export function Recurring({ rows, lookedAt }) {
  return (
    <Part title={copy.recurring.title} text={fill(copy.recurring.text, { count: lookedAt })}>
      {rows.length === 0 ? (
        <p className="mt-4 text-16 text-muted">{copy.recurring.none}</p>
      ) : (
        <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
          {rows.map(({ weakness_type: type, reports }) => (
            <li key={type} className="grid gap-x-10 gap-y-2 py-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
              <div>
                <h3 className="text-16 font-medium">{weaknessName(type)}</h3>
                <p className="text-14 text-muted">
                  {fill(copy.recurring.times, { count: reports.length, total: lookedAt })}
                </p>
              </div>
              <div className="min-w-0">
                <Reports reports={reports.slice(0, NEWEST)} />
                {reports.length > NEWEST && (
                  <Fold closed title={fill(copy.recurring.more, { count: reports.length - NEWEST })}>
                    <Reports reports={reports.slice(NEWEST)} />
                  </Fold>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Part>
  );
}

/** Arrow and word together, so colour says nothing alone (A11Y-05). */
const MARKS = { up: '↑', down: '↓', same: '=', not_comparable: '?' };
const TONES = { up: 'text-good', down: 'text-warn', same: 'text-muted', not_comparable: 'text-muted' };

/** First and latest try at the same topic, side and mode (PRD 22). */
export function BeforeAfter({ rows }) {
  return (
    <Part title={copy.before.title} text={copy.before.text}>
      {rows.length === 0 ? (
        <p className="mt-4 text-16 text-muted">{copy.before.none}</p>
      ) : (
        <table className="mt-4 w-full text-left text-16">
          <caption className="sr-only">{copy.before.title}</caption>
          <thead className="max-sm:sr-only">
            <tr className="text-14 text-muted">
              {['topic', 'first', 'latest', 'change'].map((name) => (
                <th key={name} scope="col" className="py-2 pr-4 font-normal">
                  {copy.before[name]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ title, language, mode, attempts, first, latest, change }) => (
              <tr
                key={latest.debate_id}
                className="border-t border-hairline max-sm:grid max-sm:grid-cols-[auto_auto_minmax(0,1fr)] max-sm:gap-x-6 max-sm:py-3"
              >
                <th scope="row" className="py-3 pr-4 font-normal max-sm:col-span-3 max-sm:py-1">
                  <Link to={`/app/debate/${latest.debate_id}/report`} lang={language} className="link font-medium">
                    {title}
                  </Link>
                  <span className="block text-14 text-muted">
                    {app.modes[mode]}, {fill(copy.before.attempts, { count: attempts })}
                  </span>
                </th>
                {[first, latest].map((attempt, index) => (
                  <td key={attempt.debate_id} className="py-3 pr-4 max-sm:py-1">
                    <span className="tabular text-18">{attempt.overall}</span>
                    <span className="block text-12 text-muted">
                      <span className="sm:hidden">{index ? copy.before.latest : copy.before.first} </span>
                      <time dateTime={attempt.scored_at}>{longDate(attempt.scored_at)}</time>
                    </span>
                  </td>
                ))}
                <td className={`py-3 text-14 max-sm:col-span-3 max-sm:py-1 ${TONES[change]}`}>
                  <span aria-hidden="true" className="mr-2 text-16">
                    {MARKS[change]}
                  </span>
                  {copy.before.changes[change]}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Part>
  );
}

/** Weak arguments made again and at least one level better (PRD 23.2). */
export const Landed = ({ count }) => (
  <Part title={copy.landed.title} text={count ? copy.landed.text : copy.landed.none}>
    {count > 0 && <p className="display tabular mt-3 text-28">{count}</p>}
  </Part>
);

/** Every bar has its name and its number, so the picture adds nothing that is not written. */
export function PracticeMix({ mix }) {
  if (mix.total === 0) return null;
  return (
    <Part title={copy.mix.title} text={fill(mix.total === 1 ? copy.mix.one : copy.mix.many, { count: mix.total })}>
      <div className="mt-6 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
        {Object.entries(LABELS).map(([group, names]) => (
          <div key={group}>
            <h3 className="text-14 text-muted">{copy.mix[group]}</h3>
            <ul className="mt-3 flex flex-col gap-3">
              {mix[group].map(({ key, count }) => (
                <li key={key}>
                  <p className="flex items-baseline justify-between gap-4 text-16">
                    <span>{names[key] ?? key}</span>
                    <span className="tabular text-14 text-muted">{count}</span>
                  </p>
                  <span aria-hidden="true" className="mt-1 block h-1 overflow-hidden rounded-full bg-hairline">
                    <span
                      className="block h-full origin-left rounded-full bg-text"
                      style={{ transform: `scaleX(${count / mix.total})` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Part>
  );
}
