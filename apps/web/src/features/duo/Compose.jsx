import { useState } from 'react';
import limits from '../../../../../config/limits.json';
import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';

const { duo, mic } = messages;

/**
 * An answer in writing, at any turn (DUO-13). Enter sends, Shift and Enter makes a new line.
 * @param {{debate: any, off?: string, busy: boolean, error: any, onSend: (text: string) => Promise<boolean>, onSpeak?: () => void,
 *   max?: number, label?: string, draft?: [string, (text: string) => void], children?: import('react').ReactNode}} props
 *   `draft` is for a page that has to know what is written. `children` stand above the field.
 */
export function Compose({
  debate,
  off,
  busy,
  error,
  onSend,
  onSpeak,
  max = limits.duo.text_characters,
  label = duo.write,
  draft,
  children,
}) {
  const key = `text:${debate.id}`;
  const own = useState('');
  const [text, setText] = draft ?? own;
  const left = max - text.length;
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
      {children}
      <label htmlFor={key} className="sr-only">
        {label}
      </label>
      <textarea
        id={key}
        lang={debate.language}
        rows={2}
        value={text}
        placeholder={off ?? label}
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
