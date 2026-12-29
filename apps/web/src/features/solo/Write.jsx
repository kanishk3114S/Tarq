import { useEffect, useState } from 'react';
import limits from '../../../../../config/limits.json';
import { Textarea } from '../../components/ui/Field.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import { clock, fill } from '../../lib/format.js';
import { wordsOf } from '../../lib/words.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';

const { write: copy } = messages.solo;

/**
 * The same debate in writing: the clock is only a guide, and the report is the same (A11Y-04). What is written is kept on
 * this device until it is sent.
 */
export function Write({ debate, store, busy, error, onSend }) {
  const key = `text:${debate.id}`;
  const [text, setText] = useState('');
  const [startedAt] = useState(Date.now);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    let over = false;
    store.read(key).then(
      (found) => !over && setText((now) => now || found),
      () => {},
    );
    const timer = setInterval(() => setSeconds((Date.now() - startedAt) / 1000), 1000);
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, [store, key, startedAt]);
  const words = wordsOf(text).length;
  const least = limits.scoring.min_words;
  const send = (event) => {
    event.preventDefault();
    if (!busy) void onSend(text);
  };
  return (
    <form onSubmit={send} className="enter-page flex w-full max-w-measure flex-col gap-5">
      <h2 className="display text-title">{copy.title}</h2>
      <Textarea
        label={copy.label}
        lang={debate.language}
        rows={12}
        maxLength={limits.solo.text_characters}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          void store.write(key, event.target.value).catch(() => {});
        }}
      />
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-14 text-muted">
        <span className="tabular text-16 text-text">{fill(copy.words, { count: words })}</span>
        <span className="tabular">
          {fill(copy.time, {
            time: `${clock(seconds)} / ${clock(debate.config.length_minutes * debate.time_factor * 60)}`,
          })}
        </span>
      </div>
      {words > 0 && words < least && <p className="text-14 text-warn">{fill(copy.short, { count: least })}</p>}
      <FormError>{error && errorText(error)}</FormError>
      <div className="pb-4">
        <Button
          type="submit"
          disabled={!words || text.length > limits.solo.text_characters}
          loading={busy}
          loadingLabel={copy.sending}
        >
          {copy.send}
        </Button>
      </div>
    </form>
  );
}
