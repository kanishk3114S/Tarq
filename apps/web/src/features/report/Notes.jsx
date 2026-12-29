import { Link } from 'react-router';
import { cx } from '../../lib/cx.js';
import { clock, fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { Fold } from '../debates/Fold.jsx';

const { report: copy } = messages;

/** One part of the report. @param {{title: string, aside?: import('react').ReactNode, children: import('react').ReactNode, className?: string}} props */
export const Part = ({ title, aside, children, className }) => (
  <section className={cx('report-part border-t border-hairline pt-6', className)}>
    <div className="flex items-baseline justify-between gap-4">
      <h2 className="display text-24">{title}</h2>
      {aside}
    </div>
    <div className="mt-3">{children}</div>
  </section>
);

/** Where something was said: a link to that place in the replay. */
export function Place({ debateId, note, children }) {
  const { line, number } = note;
  if (!line) return null;
  const time = children || line.seconds === null ? '' : clock(line.seconds);
  return (
    <Link
      to={`/app/debate/${debateId}/replay?at=${encodeURIComponent(line.key)}`}
      // What can be read is part of what is announced, so it can also be said to a computer that listens.
      aria-label={children ? undefined : `${copy.place} ${number} ${time}`.trim()}
      className={cx(
        'link inline-flex min-h-touch items-center whitespace-nowrap text-14 print:hidden',
        time && 'tabular',
      )}
    >
      {children ?? (time || copy.place)}
    </Link>
  );
}

/** The person's own words, and what we say about them. No quote, no claim (principle 1). */
export function Note({ debateId, lang, note, heading, children, suggestion, action }) {
  const strong = note.kind === 'strong';
  return (
    <article id={`note-${note.number}`} className="scroll-mt-24 py-5">
      {heading && (
        <h3 className="flex items-center gap-3 text-16 font-medium">
          <Number note={note} />
          {heading}
        </h3>
      )}
      <blockquote
        lang={lang}
        className={cx('mt-3 border-l-2 pl-4 text-18', strong ? 'border-good' : 'border-dashed border-warn')}
      >
        “{note.quote.text}”
      </blockquote>
      <Place debateId={debateId} note={note} />
      <div className="text-16 text-muted">{children}</div>
      {action}
      {suggestion && (
        <Fold closed title={copy.suggestionShow} note={copy.suggestionHint} className="mt-1">
          <div className="well p-4">
            <p className="text-14 text-muted">{copy.suggestion}</p>
            <p lang={lang} className="mt-1 text-16">
              {suggestion}
            </p>
          </div>
        </Fold>
      )}
    </article>
  );
}

export const Number = ({ note }) => (
  <span
    aria-hidden="true"
    className={cx(
      'tabular inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-12',
      note.kind === 'strong' ? 'border-good text-good' : 'border-dashed border-warn text-warn',
    )}
  >
    {note.number}
  </span>
);

/** What a note is called where there is no room for more. */
export const nameOf = (note, notes) => {
  const { marks } = messages.replay;
  if (note.of === 'weak')
    return fill(marks.weak, { number: notes.filter(({ of }) => of === 'weak').indexOf(note) + 1 });
  return note.of === 'slip' ? copy.slipNames[note.type] : marks[note.of];
};
