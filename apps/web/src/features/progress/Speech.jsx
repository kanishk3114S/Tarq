import { useState } from 'react';
import { Link } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useRead } from '../../app/useRead.js';
import { Select } from '../../components/ui/Field.jsx';
import { EmptyState } from '../../components/ui/display.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { clock, fill, longDate } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/insights.en.json';
import { Fold } from '../debates/Fold.jsx';
import { Loaded } from '../settings/parts.jsx';
import { Part } from './Patterns.jsx';

const { speech: copy } = messages;
const SHOWN = 5;
const seconds = (ms) => (ms / 1000).toFixed(1);
const count = (words, number) => fill(number === 1 ? words.one : words.many, { count: number });

/** One measure. A value of null is "not available", and never zero (SPEECH-01). */
const Measure = ({ name, value, unit, note }) => (
  <div className="flex flex-col gap-1">
    <dt className="text-14 text-muted">{name}</dt>
    <dd>
      {value === null ? (
        <span className="text-20 text-muted">{copy.missing}</span>
      ) : (
        <>
          <span className="display text-28">{value}</span>
          {unit && <span className="ml-2 text-14 text-muted">{unit}</span>}
        </>
      )}
      <span className="mt-1 block text-14 text-muted">{note}</span>
    </dd>
  </div>
);

function Measures({ row, own, needs }) {
  const { pace, pauses, fillers } = row;
  const range = own.range
    ? fill(copy.pace.range, own.range)
    : fill(copy.pace.later, { count: own.debates, needed: needs, language: app.onboarding.languages[own.language] });
  return (
    <dl className="mt-6 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
      <Measure
        name={copy.pace.name}
        value={pace}
        unit={copy.pace.unit}
        note={pace === null ? copy.pace.short : range}
      />
      <Measure
        name={copy.fillers.name}
        value={fillers?.per_minute ?? null}
        unit={copy.fillers.unit}
        note={
          !fillers ? copy.fillers.missing : fillers.count ? count(copy.fillers.total, fillers.count) : copy.fillers.none
        }
      />
      <Measure
        name={copy.pauses.name}
        value={pauses?.count ?? null}
        note={
          !pauses
            ? copy.pauses.missing
            : pauses.count
              ? fill(copy.pauses.longest, { seconds: seconds(pauses.longest_ms) })
              : copy.pauses.none
        }
      />
      <Measure
        name={copy.time.name}
        value={clock(row.speaking_ms / 1000)}
        unit={copy.time.unit}
        note={fill(copy.time.words, { count: row.words })}
      />
    </dl>
  );
}

const Places = ({ row, places }) => (
  <ul>
    {places.map((place) => (
      <li key={`${place.turn_id}.${place.segment_id}.${place.at_ms}.${place.before}`}>
        <Link
          to={`/app/debate/${row.debate_id}/replay?at=${encodeURIComponent(`${place.turn_id}.${place.segment_id}`)}`}
          className="motion-press -mx-2 flex min-h-touch items-baseline gap-4 rounded-control px-2 py-2 text-16 hover:bg-raised"
        >
          <span className="tabular w-10 shrink-0 text-14 text-muted">
            {place.at_ms === null ? '' : clock(place.at_ms / 1000)}
          </span>
          <span lang={row.language} className="min-w-0 text-muted break-words">
            {place.before} <mark className="bg-transparent font-medium text-text underline">{place.words}</mark>{' '}
            {place.after}
          </span>
        </Link>
      </li>
    ))}
  </ul>
);

function Fillers({ row }) {
  const { fillers } = row;
  if (!fillers?.count) return null;
  const [first, rest] = [fillers.places.slice(0, SHOWN), fillers.places.slice(SHOWN)];
  return (
    <Part title={copy.places.title} text={copy.places.text}>
      <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-16">
        {fillers.kinds.map(({ filler, count: times }) => (
          <li key={filler}>
            {filler} <span className="text-14 text-muted">{count(copy.places.times, times)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 border-t border-hairline pt-2">
        <Places row={row} places={first} />
        {rest.length > 0 && (
          <Fold closed title={fill(copy.places.more, { count: rest.length })}>
            <Places row={row} places={rest} />
          </Fold>
        )}
      </div>
    </Part>
  );
}

const Repeats = ({ row }) => (
  <Part title={copy.repeats.title} text={copy.repeats.text}>
    {row.repeats.length === 0 ? (
      <p className="mt-4 text-16 text-muted">{copy.repeats.none}</p>
    ) : (
      <ul className="mt-4 divide-y divide-hairline border-y border-hairline">
        {row.repeats.map(({ phrase, count: times }) => (
          <li key={phrase} className="flex min-h-touch items-baseline justify-between gap-4 py-3">
            <q lang={row.language} className="min-w-0 text-16 break-words">
              {phrase}
            </q>
            <span className="shrink-0 text-14 text-muted">{count(copy.places.times, times)}</span>
          </li>
        ))}
      </ul>
    )}
  </Part>
);

/** Every debate next to the others, so a change shows without a line that would look like a grade. */
const Earlier = ({ rows }) => (
  <Part title={copy.earlier.title} text={copy.earlier.text}>
    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrolling box must be reachable by keyboard */}
    <div role="group" aria-label={copy.earlier.title} tabIndex={0} className="mt-4 overflow-x-auto">
      <table className="w-full text-left text-14">
        <caption className="sr-only">{copy.earlier.title}</caption>
        <thead className="text-muted">
          <tr className="border-b border-hairline">
            {['debate', 'pace', 'fillers', 'pauses'].map((key) => (
              <th key={key} scope="col" className="py-2 pr-4 font-normal">
                {copy.earlier[key]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.debate_id} className="border-b border-hairline align-baseline">
              <th scope="row" className="py-3 pr-4 font-normal">
                <span className="block min-w-0 text-16 break-words">{row.title}</span>
                <span className="text-muted">{longDate(row.spoken_at)}</span>
              </th>
              {[row.pace, row.fillers?.per_minute, row.pauses?.count].map((value, index) => (
                <td key={index} className="tabular py-3 pr-4">
                  {value ?? <span className="text-muted">{copy.missing}</span>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </Part>
);

function Shown({ data }) {
  const { debates, ranges, range_needs: needs } = data;
  const [picked, setPicked] = useState(debates[0].debate_id);
  const row = debates.find(({ debate_id: id }) => id === picked) ?? debates[0];
  const own = ranges.find(({ language }) => language === row.language);
  return (
    <div className="flex flex-col gap-12">
      <Surface as="section" aria-label={copy.numbers} className="p-5 sm:p-7">
        {debates.length > 1 ? (
          <Select
            label={copy.one}
            value={row.debate_id}
            onChange={(event) => setPicked(event.target.value)}
            options={debates.map((item) => ({
              value: item.debate_id,
              label: fill(copy.option, { title: item.title, date: longDate(item.spoken_at) }),
            }))}
          />
        ) : (
          <>
            <h2 className="display text-20">{row.title}</h2>
            <p className="text-14 text-muted">{longDate(row.spoken_at)}</p>
          </>
        )}
        <Measures row={row} own={own} needs={needs} />
      </Surface>
      <div className="grid items-start gap-x-12 gap-y-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Fillers row={row} />
        <Repeats row={row} />
      </div>
      {debates.length > 1 && <Earlier rows={debates} />}
    </div>
  );
}

/** How you speak: facts from your own recordings, on their own and away from every score (SPEECH-02). */
export function Speech() {
  const query = useRead(['analytics', 'speech'], '/analytics/speech');
  return (
    <>
      <p className="mb-8 max-w-measure text-16 text-muted">{copy.text}</p>
      <Loaded query={query}>
        {(data) =>
          data.debates.length > 0 ? (
            <Shown data={data} />
          ) : (
            <EmptyState
              title={copy.empty.title}
              text={copy.empty.text}
              action={<ActionLink to="/app/debate/new">{copy.empty.action}</ActionLink>}
            />
          )
        }
      </Loaded>
    </>
  );
}
