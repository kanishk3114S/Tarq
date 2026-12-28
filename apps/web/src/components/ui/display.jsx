import { cx } from '../../lib/cx.js';
import { AgainstMark, AlertIcon, CheckIcon, ExploreMark, ForMark, SpinnerIcon } from '../icons.jsx';
import { Button } from './Button.jsx';

/** A panel for one object, such as a debate in a list. Not for wrapping sections. */
export const Card = ({ as: Tag = 'div', className, children, ...rest }) => (
  <Tag {...rest} className={cx('panel rim p-5 sm:p-6', className)}>
    {children}
  </Tag>
);

const SIDES = {
  for: { Mark: ForMark, className: 'bg-for text-canvas' },
  against: { Mark: AgainstMark, className: 'bg-against text-canvas' },
  explore: { Mark: ExploreMark, className: 'border border-line-strong text-text' },
};
/** Which side someone is on: colour, mark and word together (D-18). */
export function SideBadge({ side, label }) {
  const { Mark, className } = SIDES[side];
  return (
    <span className={cx('inline-flex items-center gap-2 rounded-full px-3 py-1 text-14 font-medium', className)}>
      <Mark className="size-3" />
      {label}
    </span>
  );
}

const TONES = { neutral: 'text-muted', good: 'text-good', warn: 'text-warn', bad: 'text-bad' };
/** A short state, such as Example, Low confidence or Edited transcript. */
export const Badge = ({ tone = 'neutral', children }) => (
  <span
    className={cx(
      'inline-flex shrink-0 items-center rounded-full border border-current/45 px-3 text-12 font-medium',
      TONES[tone],
    )}
  >
    {children}
  </span>
);

/** Initials, never a photo or a face. The person always has the warm white ring (ROOM-06). */
export function Avatar({ name, kind = 'person', className = 'size-touch text-18' }) {
  const looks = {
    person: 'border-text text-text',
    for: 'border-for bg-for-dim text-text',
    against: 'border-against bg-against-dim text-text',
  };
  return (
    <span
      aria-hidden="true"
      className={cx(
        'display inline-flex shrink-0 items-center justify-center rounded-full border-2',
        looks[kind],
        className,
      )}
    >
      {Array.from(name.trim())[0]?.toUpperCase()}
    </span>
  );
}

/** A quiet block with the size of what is coming, so nothing jumps when it arrives. */
export const Skeleton = ({ className }) => (
  <span aria-hidden="true" className={cx('breathe block rounded-control bg-raised', className)} />
);

/** Tell assistive technology that something is loading, once, around any number of skeletons. */
export const Loading = ({ label, children }) => (
  <div role="status" aria-busy="true">
    <span className="sr-only">{label}</span>
    {children}
  </div>
);

/** What this place is, and one thing to do. */
export const EmptyState = ({ title, text, action, as: Title = 'h2' }) => (
  <div className="panel rim flex flex-col items-start gap-3 p-6 sm:p-8">
    <Title className="display text-24">{title}</Title>
    <p className="max-w-measure text-16 text-muted">{text}</p>
    {action && <div className="mt-2">{action}</div>}
  </div>
);

/** What happened, what is safe, Retry, and an id that support can look up. */
export const ErrorState = ({
  title,
  text,
  onRetry,
  retryLabel,
  retrying,
  requestId,
  requestIdLabel,
  as: Title = 'h2',
}) => (
  <div role="alert" className="panel rim flex flex-col items-start gap-3 p-6 sm:p-8">
    <Title className="display flex items-center gap-2 text-20">
      <AlertIcon className="size-6 shrink-0 text-bad" />
      {title}
    </Title>
    <p className="max-w-measure text-16 text-muted">{text}</p>
    {onRetry && (
      <Button variant="secondary" onClick={onRetry} loading={retrying} className="mt-2">
        {retryLabel}
      </Button>
    )}
    {requestId && (
      <p className="text-12 text-muted">
        {requestIdLabel} <code className="tabular select-all break-all">{requestId}</code>
      </p>
    )}
  </div>
);

/**
 * Named steps of real work. No percentages, because nobody knows them.
 * @param {{stages: {key: string, label: string, state: 'done' | 'current' | 'waiting' | 'failed', note?: string}[], stateLabels: Record<string, string>, label: string}} props
 */
export function ProgressStages({ stages, stateLabels, label }) {
  const current = stages.find(({ state }) => state === 'current' || state === 'failed');
  return (
    <div>
      <p role="status" className="sr-only">
        {current ? `${current.label}. ${stateLabels[current.state]}` : ''}
      </p>
      <ol aria-label={label} className="flex flex-col gap-3">
        {stages.map(({ key, label: name, state, note }) => (
          <li
            key={key}
            aria-current={state === 'current' ? 'step' : undefined}
            className={cx('flex items-start gap-3 text-16', state === 'waiting' && 'text-muted')}
          >
            <span className="mt-1 inline-flex size-4 shrink-0 items-center justify-center">
              {state === 'done' && <CheckIcon className="size-4 text-good" />}
              {state === 'current' && <SpinnerIcon className="spin-slow size-4" />}
              {state === 'failed' && <AlertIcon className="size-4 text-bad" />}
              {state === 'waiting' && <span className="size-2 rounded-full border border-line-strong" />}
            </span>
            <span className={state === 'current' ? 'font-medium' : undefined}>
              {name}
              <span className="sr-only">, {stateLabels[state]}</span>
              {note && <span className="block text-14 font-normal text-muted">{note}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One number with its name. Without data it says so and never shows a zero (principle 4). */
export const Stat = ({ label, value, unit, note }) => (
  <div className="flex flex-col gap-1">
    <dt className="text-14 text-muted">{label}</dt>
    <dd>
      {value == null ? (
        <span className="text-16">{note}</span>
      ) : (
        <>
          <span className="tabular text-28">{value}</span>
          {unit && <span className="ml-1 text-14 text-muted">{unit}</span>}
          {note && <span className="block text-14 text-muted">{note}</span>}
        </>
      )}
    </dd>
  </div>
);
