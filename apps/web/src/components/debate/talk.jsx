import { cx } from '../../lib/cx.js';
import { clock } from '../../lib/format.js';
import { AgainstMark, AlertIcon, CheckIcon, ChevronDownIcon, ExploreMark, ForMark } from '../icons.jsx';
import { Avatar, SideBadge } from '../ui/display.jsx';

/**
 * One line of a transcript. A mark underlines it and ties it to a note: solid for strong, wavy for weak, plus the
 * note's number, so the difference never depends on colour (A11Y-05).
 * @typedef {{kind: 'strong' | 'weak', number: number, label: string, href: string}} Mark
 * @param {{seconds: number | null, text: string, lang?: string, mark?: Mark, marks?: Mark[], active?: boolean,
 *   onMark?: (number: number) => void, onJump?: (seconds: number) => void, jumpLabel?: string}} props
 *   `active` lights up the line whose note is open, or that is being played. Without `seconds` there is no time.
 */
export function TranscriptSegment({
  seconds,
  text,
  lang,
  mark,
  marks = mark ? [mark] : [],
  active = false,
  onMark,
  onJump,
  jumpLabel,
}) {
  const time = seconds !== null && <time className="tabular text-12 text-muted">{clock(seconds)}</time>;
  const kind = marks[0]?.kind;
  return (
    <div
      className={cx(
        'motion-press grid gap-x-2 rounded-control px-3 py-2',
        time && 'grid-cols-[3rem_1fr]',
        active && 'bg-raised shadow-rim',
      )}
    >
      {time &&
        (onJump ? (
          <button
            type="button"
            onClick={() => onJump(seconds)}
            aria-label={`${jumpLabel} ${clock(seconds)}`}
            className="-my-2 flex min-h-touch items-center self-start hover:underline"
          >
            {time}
          </button>
        ) : (
          <span>{time}</span>
        ))}
      <p lang={lang} className="text-16">
        <span
          className={cx(
            kind && 'underline decoration-2 underline-offset-6',
            kind === 'strong' && 'decoration-good',
            kind === 'weak' && 'decoration-warn decoration-wavy',
          )}
        >
          {text}
        </span>
        {marks.map(({ kind: look, number, label, href }) => (
          <a
            key={number}
            href={href}
            onClick={() => onMark?.(number)}
            aria-label={label}
            lang="en"
            className={cx(
              'motion-press tabular relative ml-2 inline-flex size-6 items-center justify-center rounded-full border text-12 before:absolute before:-inset-2 hover:bg-raised',
              look === 'strong' ? 'border-good text-good' : 'border-warn text-warn',
            )}
          >
            {number}
          </a>
        ))}
      </p>
    </div>
  );
}

/**
 * The person's own words and what we say about them. No quote, no claim (principle 1). With `onToggle` it folds: a
 * native details element, so it also opens without JavaScript and when a link points into it.
 * @param {{id?: string, quote: string, seconds: number, lang?: string, kind: 'strong' | 'weak', number: number, heading: string, slip?: string,
 *   why: string, suggestion?: {label: string, text: string}, open?: boolean, onToggle?: () => void}} props
 */
export function QuoteBlock({ id, quote, seconds, lang, kind, number, heading, slip, why, suggestion, open, onToggle }) {
  const title = (
    <h4 className="flex grow items-center gap-3 text-16 font-medium">
      <span
        aria-hidden="true"
        className={cx(
          'tabular inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-12',
          kind === 'strong' ? 'border-good text-good' : 'border-warn text-warn',
        )}
      >
        {number}
      </span>
      {heading}
    </h4>
  );
  const body = (
    <>
      <blockquote lang={lang} className="text-16">
        “{quote}”{' '}
        <time lang="en" className="tabular whitespace-nowrap text-12 text-muted">
          {clock(seconds)}
        </time>
      </blockquote>
      <p className="mt-2 text-16 text-muted">
        {slip && <strong className="font-medium text-text">{slip}. </strong>}
        {why}
      </p>
      {suggestion && (
        <div className="well mt-4 p-4">
          <p className="text-14 text-muted">{suggestion.label}</p>
          <p lang={lang} className="mt-1 text-16">
            {suggestion.text}
          </p>
        </div>
      )}
    </>
  );
  if (!onToggle)
    return (
      <article id={id} className="scroll-mt-24 py-5">
        {title}
        <div className="mt-3">{body}</div>
      </article>
    );
  return (
    <details open={open} className="group">
      <summary
        onClick={(event) => {
          event.preventDefault();
          onToggle();
        }}
        className="flex min-h-touch list-none items-center gap-3 rounded-control py-3 [&::-webkit-details-marker]:hidden"
      >
        {title}
        <ChevronDownIcon className="motion-press size-5 shrink-0 text-muted group-open:rotate-180" />
      </summary>
      <div id={id} className="enter-rise scroll-mt-24 pb-5 sm:pl-8">
        {body}
      </div>
    </details>
  );
}

/**
 * Who is in the room, which side they hold, and what they are doing right now, in words. The person has the warm white
 * ring in every mode, and the badge next to it says the side (ROOM-06).
 */
export function ParticipantCard({ name, about, side, sideLabel, status, own = false, active = false }) {
  return (
    <div
      aria-current={active || undefined}
      className={cx('flex items-center gap-3 border-l-2 py-2 pl-3', active ? 'border-text' : 'border-transparent')}
    >
      <Avatar name={name} kind={own ? 'person' : (side ?? 'person')} />
      <div className="min-w-0 grow">
        <p className="truncate text-16 font-medium">{name}</p>
        <p className="truncate text-14 text-muted">{about}</p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        {side && <SideBadge side={side} label={sideLabel} />}
        <span className={cx('text-14', active ? 'text-text' : 'text-muted')}>{status}</span>
      </div>
    </div>
  );
}

const VOICES = {
  for: { Mark: ForMark, mark: 'text-for', paper: 'bg-for-dim' },
  against: { Mark: AgainstMark, mark: 'text-against', paper: 'bg-against-dim' },
  explore: { Mark: ExploreMark, mark: 'text-muted', paper: 'bg-raised' },
};

/** The moderator of a discussion: neutral, on no side, and quieter than anybody who argues. */
export const ModeratorLine = ({ name, lang, text }) => (
  <p className="border-l border-line-strong pl-4 text-14 text-muted">
    <span className="font-medium text-text">{name}</span> <span lang={lang}>{text}</span>
  </p>
);

/**
 * One message in a live debate. For sits left, Against sits right, and the person's own words have the warm white edge.
 * `pending` says that more is coming, `quote` is what it answers, and `actions` are buttons below it.
 * @param {{speaker: string, side: 'for' | 'against' | 'explore', own?: boolean, lang?: string, sentences: string[],
 *   pending?: string, quote?: string | null, actions?: import('react').ReactNode}} props
 */
export function MessageBubble({ speaker, side, own = false, lang, sentences, pending, quote, actions }) {
  const { Mark, mark, paper } = VOICES[side];
  return (
    <article className={cx('flex w-11/12 flex-col gap-1 sm:w-3/4', side === 'against' && 'self-end')}>
      <p className={cx('flex items-center gap-2 text-14 font-medium', side === 'against' && 'justify-end')}>
        <Mark className={cx('size-3', mark)} />
        {speaker}
      </p>
      <div className={cx('rounded-panel px-4 py-3', paper, own && 'border-2 border-text')}>
        {quote && (
          <blockquote lang={lang} className="mb-2 border-l-2 border-line-strong pl-3 text-14 text-muted">
            “{quote}”
          </blockquote>
        )}
        <p lang={lang} className="text-18">
          {sentences.join(' ')}
        </p>
        {pending && (
          <p role="status" className="mt-2 text-14 text-muted">
            {pending}
          </p>
        )}
      </div>
      {actions && <div className={cx('flex flex-wrap', side === 'against' && 'justify-end')}>{actions}</div>}
    </article>
  );
}

const TAGS = {
  strong: { className: 'border-good text-good', Icon: CheckIcon },
  solid: { className: 'border-line-strong text-text', Icon: null },
  missed: { className: 'border-warn text-warn', Icon: AlertIcon },
  off_topic: { className: 'border-bad text-bad', Icon: AlertIcon },
};
/**
 * Every user turn with its tag and one sentence (PRD 10.3). The tags do not change the score, and the caption says so.
 * @param {{label: string, note: string, turns: {round: string, tag: keyof typeof TAGS, tagLabel: string, text: string}[]}} props
 */
export function TurnTimeline({ label, note, turns }) {
  return (
    <div>
      <ol aria-label={label} className="border-l border-hairline">
        {turns.map(({ round, tag, tagLabel, text }) => {
          const { className, Icon } = TAGS[tag];
          return (
            <li
              key={round}
              className="relative flex flex-col gap-1 py-3 pl-6 sm:grid sm:grid-cols-[6rem_8rem_1fr] sm:items-baseline sm:gap-4"
            >
              <span
                aria-hidden="true"
                className={cx('absolute -left-1 top-6 size-2 rotate-45 border bg-canvas', className)}
              />
              <span className="tabular text-14 text-muted">{round}</span>
              <span className={cx('inline-flex items-center gap-1 text-14 font-medium', className)}>
                {Icon && <Icon className="size-4" />}
                {tagLabel}
              </span>
              <span className="text-16">{text}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-14 text-muted">{note}</p>
    </div>
  );
}
