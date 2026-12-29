import { useState } from 'react';
import limits from '../../../../../config/limits.json';
import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';

const { duo, mic } = messages;
const MAX = limits.duo.text_characters;

/** An answer in writing, at any turn (DUO-13). Enter sends, Shift and Enter makes a new line. */
export function Compose({ debate, off, busy, error, onSend, onSpeak }) {
  const key = `text:${debate.id}`;
  const [text, setText] = useState('');
  const left = MAX - text.length;
  const send = async () => {
    if (off || busy || !text.trim() || left < 0) return;
    if (await onSend(text)) setText('');
  };
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
      className="mx-auto flex w-full max-w-measure flex-col gap-2 pb-2 pt-1"
    >
      <label htmlFor={key} className="sr-only">
        {duo.write}
      </label>
      <textarea
        id={key}
        lang={debate.language}
        rows={2}
        value={text}
        placeholder={off ?? duo.write}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          void send();
        }}
        className="compose well motion-press w-full resize-none rounded-control border border-line-strong px-4 py-3 text-16 placeholder:text-muted hover:border-text"
      />
      <FormError>{error && errorText(error)}</FormError>
      <div className="flex items-center gap-3">
        <Button
          type="submit"
          disabled={Boolean(off) || !text.trim() || left < 0}
          loading={busy}
          loadingLabel={duo.sending}
        >
          {duo.send}
        </Button>
        {onSpeak && (
          <Button variant="ghost" onClick={onSpeak}>
            {mic.speak}
          </Button>
        )}
        <span className={`tabular ml-auto text-12 ${left < 0 ? 'text-bad' : 'text-muted'}`}>
          {left < 200 && fill(duo.left, { count: left })}
        </span>
      </div>
    </form>
  );
}
