import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { AlertIcon, CheckIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Textarea } from '../../components/ui/Field.jsx';
import { Dialog } from '../../components/ui/overlays.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { FormError } from '../account/fields.jsx';
import { TopicList } from './TopicPicker.jsx';

const { custom } = messages.setup;
const MIN = 15;
const TONES = {
  allow: 'border-good text-good',
  careful: 'border-warn text-warn',
  reframe: 'border-warn text-warn',
  reject: 'border-bad text-bad',
};
const MAX = 200;

/** Somebody's own topic: checked once, reworded neutrally, and only then used (TOPIC-07). */
export function CustomTopic({ language, onPick, onOwn, onClose }) {
  const { session } = useSession();
  const queries = useQueryClient();
  const quota = useRead(['quota'], '/users/me/quota');
  const [text, setText] = useState('');
  const [result, setResult] = useState(/** @type {any} */ (null));
  const [problem, setProblem] = useState(/** @type {string | undefined} */ (undefined));
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const answer = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    if (result) answer.current?.focus();
  }, [result]);

  const check = async (event) => {
    event.preventDefault();
    if (busy) return;
    const { length } = text.trim();
    if (length < MIN || length > MAX) {
      setProblem(length < MIN ? custom.tooShort : custom.tooLong);
      return;
    }
    setBusy(true);
    setFailure('');
    try {
      const body = { text: text.trim(), language };
      setResult((await session.request('/topics/custom/check', { method: 'POST', body })).data);
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
      void queries.invalidateQueries({ queryKey: ['quota'] });
    }
  };
  const left = quota.data?.topic_checks.left;
  const words = custom[result?.result];
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={custom.title}
      description={result ? undefined : custom.text}
      closeLabel={publicMessages.common.close}
    >
      {!result && (
        <form onSubmit={check} noValidate className="mt-6 flex flex-col items-start gap-4">
          <div className="w-full">
            <Textarea
              label={custom.label}
              lang={language}
              placeholder={custom.placeholder}
              value={text}
              rows={3}
              maxLength={MAX}
              overLimit={custom.tooLong}
              error={problem}
              helper={left === undefined ? undefined : fill(custom.left, { count: left })}
              onChange={(event) => {
                setProblem(undefined);
                setText(event.target.value);
              }}
            />
          </div>
          <FormError>{failure}</FormError>
          <Button type="submit" loading={busy} loadingLabel={custom.checking} disabled={left === 0}>
            {custom.check}
          </Button>
        </form>
      )}
      {result && (
        <div ref={answer} tabIndex={-1} className="enter-page mt-6 flex flex-col items-start gap-4 outline-none">
          <span
            aria-hidden="true"
            className={`enter-pop inline-flex size-10 items-center justify-center rounded-full border ${TONES[result.result]}`}
          >
            {result.result === 'allow' ? <CheckIcon className="size-5" /> : <AlertIcon className="size-5" />}
          </span>
          {result.result === 'reject' ? (
            <>
              <h3 className="text-18 font-medium">{custom.rejectTitle}</h3>
              <p className="text-16 text-muted">{custom.reasons[result.reason]}</p>
              <div className="w-full">
                <p className="text-14 text-muted">{custom.alternatives}</p>
                <TopicList topics={result.alternatives} language={language} onPick={onPick} />
              </div>
            </>
          ) : (
            <>
              <p className="text-16 text-muted">{words}</p>
              <p lang={language} className="display text-24">
                {result.proposition}
              </p>
            </>
          )}
          <div className="flex flex-wrap gap-3">
            {result.check_token && <Button onClick={() => onOwn(result)}>{custom.use}</Button>}
            <Button variant="secondary" onClick={() => setResult(null)}>
              {custom.again}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
