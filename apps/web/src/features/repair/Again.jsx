import { useCallback, useEffect, useMemo, useState } from 'react';
import limits from '../../../../../config/limits.json';
import { useOnline } from '../../app/AppShell.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Textarea } from '../../components/ui/Field.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import { canRecord } from '../../lib/recorder.js';
import messages from '../../messages/insights.en.json';
import { FormError } from '../account/fields.jsx';
import { MicrophoneProblem, SavedCard } from '../room/DeviceCard.jsx';
import { SpeakDock } from '../room/SpeakDock.jsx';
import { useTake } from '../room/useTake.js';
import { useWork } from '../room/useWork.js';
import { useSettings } from '../settings/useSettings.js';
import { nameOf } from './name.js';
import { Preview, Recording, Sending } from '../solo/Recording.jsx';

const { repair: copy } = messages;
const { seconds: SECONDS, characters: CHARACTERS } = limits.repairs;
const GRACE = 3;
const MORE_TIME = 1.5;
const rulesFor = (seconds) => ({ stop_ms: (seconds + GRACE) * 1000, longest_ms: (seconds + 5) * 1000 });
const TAKES = 3;

/** In writing: the same question and the same judge. What is written stays on this device until it is sent. */
function Write({ debate, weak, name, store, onSent, onSpeak }) {
  const work = useWork();
  const [text, setText] = useState('');
  useEffect(() => {
    let over = false;
    store.read(name).then(
      (found) => !over && setText((now) => now || found),
      () => {},
    );
    return () => {
      over = true;
    };
  }, [store, name]);
  const send = async (event) => {
    event.preventDefault();
    const body = { argument_unit_id: weak.unit_id, input_type: 'text', content: text };
    if (!(await work.post('write', `/debates/${debate.id}/repairs`, { body }))) return;
    void store.write(name, '').catch(() => {});
    await onSent();
  };
  return (
    <form onSubmit={send} className="enter-page flex flex-col gap-4">
      <Textarea
        label={copy.label}
        lang={debate.language}
        rows={7}
        maxLength={CHARACTERS}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          void store.write(name, event.target.value).catch(() => {});
        }}
      />
      <FormError>{work.error && errorText(work.error)}</FormError>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={!text.trim()} loading={work.busy !== ''} loadingLabel={copy.sending}>
          {copy.send}
        </Button>
        {canRecord() && (
          <Button variant="ghost" onClick={onSpeak}>
            {copy.speak}
          </Button>
        )}
      </div>
    </form>
  );
}

/** Speaking or writing the argument again. Speaking goes the same way as every turn: safe here until the server has it. */
export function Again({ debate, weak, writing, onWriting, onSent }) {
  const online = useOnline();
  const { data: settings } = useSettings();
  // The server reads the same setting when the try begins (A11Y-08).
  const seconds = SECONDS * (settings?.accessibility.more_time ? MORE_TIME : 1);
  const rules = useMemo(() => rulesFor(seconds), [seconds]);
  const name = nameOf(debate.id, weak.unit_id);
  const to = useMemo(() => ({ path: `/debates/${debate.id}/repairs`, item: 'repair' }), [debate.id]);
  const sent = useCallback(async () => {
    await onSent();
  }, [onSent]);
  const take = useTake({ debateId: name, to, limits: rules, onSent: sent });
  const send = () => void take.send({ about: { argument_unit_id: weak.unit_id } });
  const write = () => onWriting(true);

  if (take.sending.busy || take.sending.error)
    return <Sending sending={take.sending} onCancel={take.cancel} onRetry={send} />;
  if (writing)
    return (
      <Write
        debate={debate}
        weak={weak}
        name={name}
        store={take.store}
        onSent={onSent}
        onSpeak={() => onWriting(false)}
      />
    );
  if (take.saved === undefined) return null;
  // One the server already knows has been judged.
  const waiting = take.saved && !take.saved.turn_id ? take.saved : null;
  if (waiting)
    return (
      <SavedCard
        seconds={waiting.elapsed_ms / 1000}
        onGoOn={waiting.finished ? undefined : () => void take.goOn()}
        onUse={take.useSaved}
        onDrop={() => void take.drop()}
      />
    );
  const begin = () => void take.begin();
  if (!canRecord()) return <MicrophoneProblem problem="unsupported" onRetry={() => {}} onWrite={write} />;
  if (['denied', 'missing', 'busy'].includes(take.problem))
    return <MicrophoneProblem problem={take.problem} onRetry={begin} onWrite={write} />;
  if (take.interrupted)
    return (
      <SavedCard
        interrupted
        seconds={take.elapsed_ms / 1000}
        onGoOn={() => void take.goOn()}
        onUse={() => void take.stop()}
        onDrop={() => void take.drop()}
      />
    );
  if (take.phase === 'finished' && take.take)
    return <Preview take={take} limit={TAKES} onSend={send} onAgain={begin} />;
  const live = ['recording', 'requesting', 'working'].includes(take.phase);
  return (
    <div className="panel rim flex flex-col items-center gap-6 p-5 sm:p-7">
      {live ? (
        <Recording take={take} side={debate.user_position} seconds={seconds} grace={GRACE} offline={!online} />
      ) : (
        <p className="max-w-narrow text-center text-18">{fill(copy.speakText, { seconds })}</p>
      )}
      <SpeakDock tapOnly take={take} onStart={begin} onStop={take.stop} onWrite={live ? undefined : write} />
    </div>
  );
}
