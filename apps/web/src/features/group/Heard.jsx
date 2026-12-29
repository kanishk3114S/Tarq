import { useEffect, useRef, useState } from 'react';
import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';

const { heard: copy } = messages.group;

/**
 * What was heard, for a few seconds, before anybody else sees it (GROUP-06). It goes out by itself, unless the person
 * waits, edits or throws it away. After a reload it waits.
 * @param {{turn: any, lang: string, seconds: number, auto: boolean, max: number, busy: string, error: any,
 *   onSend: (text?: string) => void, onDiscard: () => void}} props
 */
export function Heard({ turn, lang, seconds, auto, max, busy, error, onSend, onDiscard }) {
  const [left, setLeft] = useState(auto ? seconds : null);
  const [text, setText] = useState(/** @type {string | null} */ (null));
  const editing = text !== null;
  const card = useRef(/** @type {HTMLElement | null} */ (null));
  useEffect(() => {
    // The time runs, so the buttons have to be in sight.
    card.current?.scrollIntoView({ block: 'end' });
  }, [editing]);
  const newest = useRef(onSend);
  useEffect(() => {
    newest.current = onSend;
  });
  useEffect(() => {
    if (left === null) return undefined;
    const timer = setTimeout(() => {
      if (left > 1) setLeft(left - 1);
      else {
        setLeft(null);
        newest.current();
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [left]);
  const tooLong = editing && text.length > max;
  return (
    <section
      ref={card}
      aria-label={copy.title}
      className="panel rim enter-page flex w-full max-w-measure flex-col gap-3 p-5"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="display text-20">{copy.title}</h2>
        <span className="tabular shrink-0 text-14 text-muted">
          {left === null ? copy.waits : fill(copy.soon, { count: left })}
        </span>
      </div>
      {left !== null && (
        <div aria-hidden="true" className="h-1 overflow-hidden rounded-full bg-hairline">
          <div className="time-left h-full rounded-full bg-text" style={{ '--time': `${seconds}s` }} />
        </div>
      )}
      {editing ? (
        <textarea
          aria-label={copy.field}
          lang={lang}
          rows={3}
          value={text}
          // The person asked for this field a moment ago.
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          onChange={(event) => setText(event.target.value)}
          className="compose well w-full resize-none rounded-control border border-line-strong px-4 py-3 text-16 hover:border-text"
        />
      ) : (
        <p role="status" lang={lang} className="heard text-18">
          {turn.content}
        </p>
      )}
      <FormError>{error && errorText(error)}</FormError>
      <div className="flex flex-wrap gap-2">
        <Button
          loading={busy === 'send'}
          disabled={editing && (!text.trim() || tooLong)}
          onClick={() => {
            setLeft(null);
            onSend(editing && text.trim() !== turn.content ? text.trim() : undefined);
          }}
        >
          {copy.send}
        </Button>
        {!editing && (
          <Button
            variant="secondary"
            onClick={() => {
              setLeft(null);
              setText(turn.content);
            }}
          >
            {copy.edit}
          </Button>
        )}
        {left !== null && (
          <Button variant="secondary" onClick={() => setLeft(null)}>
            {copy.wait}
          </Button>
        )}
        <Button
          variant="ghost"
          loading={busy === 'discard'}
          onClick={() => {
            setLeft(null);
            onDiscard();
          }}
        >
          {copy.drop}
        </Button>
        {editing && (
          <span className={`tabular ml-auto self-center text-12 ${tooLong ? 'text-bad' : 'text-muted'}`}>
            {text.length > max - 200 && fill(messages.duo.left, { count: max - text.length })}
          </span>
        )}
      </div>
    </section>
  );
}
