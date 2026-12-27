import { cx } from '../../lib/cx.js';
import { fill } from '../../lib/format.js';
import { LEVEL_TOPS, MAX_SCORE, levelIndex } from './levels.js';

/**
 * One skill on the 0 to 96 scale. With fewer than three scores it says what is missing and shows no number (SKILL-02).
 * @param {{name: string, value: number | null, debatesNeeded?: number, levelNames: string[], quiet?: boolean,
 *   messages: {needsOne: string, needsMany: string}}} props `quiet` steps back while other skills are being shown.
 */
export function SkillBar({ name, value, debatesNeeded = 0, levelNames, messages, quiet = false }) {
  const missing = value == null;
  return (
    <div className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-2 py-2">
      <span className={cx('text-16', quiet && 'text-muted')}>{name}</span>
      {missing ? (
        <span className="text-14 text-muted">
          {fill(debatesNeeded === 1 ? messages.needsOne : messages.needsMany, { count: debatesNeeded })}
        </span>
      ) : (
        <span className="text-14 text-muted">
          {levelNames[levelIndex(value)]}{' '}
          <span className={cx('tabular ml-1 text-14', !quiet && 'text-text')}>{value}</span>
        </span>
      )}
      <span
        aria-hidden="true"
        className={cx(
          'relative col-span-2 block overflow-hidden',
          missing ? 'h-1 border-b border-dashed border-line-strong' : 'h-1 rounded-full bg-hairline',
        )}
      >
        {!missing && (
          <span
            className={cx(
              'motion-press absolute inset-0 origin-left rounded-full',
              quiet ? 'bg-line-strong' : 'bg-text',
            )}
            style={{ transform: `translateX(${(value / MAX_SCORE) * 100 - 100}%)` }}
          />
        )}
        {!missing &&
          LEVEL_TOPS.slice(0, 4).map((top) => (
            <span
              key={top}
              className="absolute inset-y-0 w-px bg-surface"
              style={{ left: `${(top / MAX_SCORE) * 100}%` }}
            />
          ))}
      </span>
    </div>
  );
}

/**
 * One criterion of a rubric: its level from 0 to 5 as filled steps, and how much it counts.
 * @param {{name: string, weight: string, level: number, levelName: string}} props
 */
export const CriterionBar = ({ name, weight, level, levelName }) => (
  <div className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
    <span className="text-14">{name}</span>
    <span className="tabular text-12 text-muted">{weight}</span>
    <span className="sr-only">{levelName}</span>
    <span aria-hidden="true" className="col-span-2 grid grid-cols-5 gap-1">
      {[1, 2, 3, 4, 5].map((step) => (
        <span key={step} className={cx('h-1 rounded-full', step <= level ? 'bg-text' : 'bg-hairline')} />
      ))}
    </span>
  </div>
);
