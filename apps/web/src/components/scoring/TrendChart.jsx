import { memo, useMemo, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { fill } from '../../lib/format.js';
import { LEVEL_TOPS, MAX_SCORE } from './levels.js';

const across = (index, count) => ((index + 0.5) / count) * 100;
const y = (value) => 100 - (Math.min(Math.max(value, 0), MAX_SCORE) / MAX_SCORE) * 100;

/** One run per scoring version, because the line stops where it changes. */
function runsOf(points) {
  const runs = [];
  for (const [index, point] of points.entries()) {
    const run = runs.at(-1);
    if (run && run[0].version === point.version) run.push({ ...point, index });
    else runs.push([{ ...point, index }]);
  }
  return runs;
}

/** Apart and remembered: moving over the chart changes one point and never draws the lines again. */
const Drawing = memo(function Drawing({ runs, count, band }) {
  const averages = runs.map((run) => run.filter(({ average }) => average != null)).filter((run) => run.length > 1);
  const line = (items, shift = 0) =>
    items.map(({ index, value }) => `${across(index, count)} ${y(value + shift)}`).join('L');
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      className="absolute inset-0 size-full overflow-visible"
    >
      {[0, ...LEVEL_TOPS].map((tick) => (
        <path key={tick} d={`M0 ${y(tick)}H100`} className="stroke-hairline" vectorEffect="non-scaling-stroke" />
      ))}
      {runs.map((run) => (
        <g key={run[0].version}>
          <path
            d={`M${line(run, band)}L${line(run.toReversed(), -band)}Z`}
            className="fill-line-strong/25 stroke-line-strong/60"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={`M${line(run)}`}
            fill="none"
            className="stroke-text"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        </g>
      ))}
      {averages.map((run) => (
        <path
          key={run[0].index}
          d={`M${line(run.map(({ index, average }) => ({ index, value: average })))}`}
          fill="none"
          className="stroke-for-bright"
          strokeWidth="2"
          strokeDasharray="2 5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {runs.slice(1).map((run) => (
        <path
          key={run[0].version}
          d={`M${(run[0].index / count) * 100} 0V100`}
          className="stroke-warn"
          strokeWidth="2"
          strokeDasharray="4 4"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
});

/**
 * One skill over time. The outlined band is the noise band: a move inside it means nothing (TRUST-02). Where the
 * evaluator changed, the line stops and starts again, with a different point shape (TRUST-04). A slider lies over the
 * drawing: the mouse, a finger or the arrow keys pick a debate, and the note says honestly what its score means.
 * @param {{title: string, points: {label: string, value: number, version: string, average?: number | null}[], band: number, tall?: boolean,
 *   messages: {summary: string, band: string, break: string, table: string, debate: string, score: string, version: string,
 *     inspect: string, point: string, same: string, up: string, down: string, first: string, restart: string, average?: string}}} props
 *   A dotted line follows `average` where there is one, and stops with the scoring version like the other.
 */
export function TrendChart({ title, points, band, messages, tall = false }) {
  const [picked, setPicked] = useState(points.length - 1);
  const [asked, setAsked] = useState(false);
  const x = (index) => across(index, points.length);
  const runs = useMemo(() => runsOf(points), [points]);
  const averaged = points.some(({ average }) => average != null);
  const point = points[picked];
  const change = () => {
    if (picked === 0) return messages.first;
    const before = points[picked - 1];
    if (before.version !== point.version) return messages.restart;
    const difference = point.value - before.value;
    if (Math.abs(difference) <= band) return messages.same;
    return fill(difference > 0 ? messages.up : messages.down, { points: Math.abs(difference) });
  };
  const spoken = `${fill(messages.point, { debate: point.label, score: point.value })}. ${change()}`;

  return (
    <figure>
      <figcaption className="text-14 text-muted">
        <span className="font-medium text-text">{title}.</span>{' '}
        {fill(messages.summary, { first: points[0].value, last: points.at(-1).value, count: points.length })}
      </figcaption>
      <div className="mt-6 grid grid-cols-[auto_1fr] gap-x-3">
        <div className="relative w-6" aria-hidden="true">
          {[0, ...LEVEL_TOPS].map((tick) => (
            <span
              key={tick}
              className="tabular absolute right-0 -translate-y-1/2 text-12 text-muted"
              style={{ top: `${y(tick)}%` }}
            >
              {tick}
            </span>
          ))}
        </div>
        <div
          className={cx(
            'relative rounded-control has-focus-visible:outline-2 has-focus-visible:outline-offset-4 has-focus-visible:outline-text',
            tall ? 'h-figure' : 'h-figure-md',
          )}
        >
          <Drawing runs={runs} count={points.length} band={band} />
          {runs.flatMap((run, runIndex) =>
            run.map(({ index, value }) => (
              <span
                key={index}
                aria-hidden="true"
                style={{ left: `${x(index)}%`, top: `${y(value)}%` }}
                className={cx(
                  'motion-press absolute size-2 -translate-1/2 border-2 border-text',
                  asked && index === picked ? 'scale-150 bg-text' : 'bg-surface',
                  runIndex % 2 === 0 && 'rounded-full',
                )}
              />
            )),
          )}
          {asked && (
            <p
              aria-hidden="true"
              className="enter-fade pointer-events-none absolute top-0 w-figure-sm rounded-control border border-rim bg-raised px-3 py-2 text-12 text-muted shadow-float"
              style={x(picked) > 50 ? { right: `${100 - x(picked) + 4}%` } : { left: `${x(picked) + 4}%` }}
            >
              <span className="block text-14 font-medium text-text">
                {fill(messages.point, { debate: point.label, score: point.value })}
              </span>
              {change()}
            </p>
          )}
          <input
            type="range"
            min={0}
            max={points.length - 1}
            value={picked}
            aria-label={messages.inspect}
            aria-valuetext={spoken}
            onFocus={() => setAsked(true)}
            onBlur={() => setAsked(false)}
            onPointerLeave={() => setAsked(false)}
            onPointerMove={(event) => {
              const { left, width } = event.currentTarget.getBoundingClientRect();
              const share = (event.clientX - left) / width;
              setPicked(Math.min(points.length - 1, Math.max(0, Math.floor(share * points.length))));
              setAsked(true);
            }}
            onChange={(event) => {
              setPicked(Number(event.target.value));
              setAsked(true);
            }}
            className="absolute inset-0 size-full cursor-crosshair appearance-none opacity-0"
          />
        </div>
      </div>
      <ul className="mt-5 flex flex-col gap-2 text-14 text-muted lg:flex-row lg:gap-6">
        <li className="flex items-center gap-2">
          <span aria-hidden="true" className="h-4 w-6 shrink-0 border border-line-strong/60 bg-line-strong/25" />
          {fill(messages.band, { band })}
        </li>
        {averaged && (
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="w-6 shrink-0 border-t-2 border-dotted border-for-bright" />
            {messages.average}
          </li>
        )}
        {runs.length > 1 && (
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="mx-3 h-4 shrink-0 border-l-2 border-dashed border-warn" />
            {messages.break}
          </li>
        )}
      </ul>
      <details className="mt-3 text-14">
        <summary className="link inline-flex min-h-touch items-center text-muted">{messages.table}</summary>
        <table className="mt-2 w-full max-w-narrow text-left">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="text-muted">
              {[messages.debate, messages.score, ...(averaged ? [messages.average] : []), messages.version].map(
                (heading) => (
                  <th key={heading} scope="col" className="py-1 pr-4 font-normal">
                    {heading}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {points.map((point) => (
              <tr key={point.label} className="border-t border-hairline">
                <th scope="row" className="py-1 pr-4 font-normal">
                  {point.label}
                </th>
                <td className="tabular pr-4">{point.value}</td>
                {averaged && <td className="tabular pr-4">{point.average ?? ''}</td>}
                <td>{point.version}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
