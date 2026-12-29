import { useEffect, useRef } from 'react';
import { ActionLink } from '../../app/AppShell.jsx';
import { SpinnerIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/insights.en.json';
import publicMessages from '../../messages/en.json';
import { FormError } from '../account/fields.jsx';
import { Fold } from '../debates/Fold.jsx';
import { DeviceCard } from '../room/DeviceCard.jsx';
import { useSlow } from '../room/Heard.jsx';
import { useWork } from '../room/useWork.js';

const { repair: copy } = messages;
const { levels } = publicMessages.common;
const levelName = (level) => levels[level - 1] ?? copy.level0;

/** The server is listening to it or reading it. */
export function Reading() {
  const slow = useSlow(true, 15_000);
  return (
    <div role="status" className="panel rim enter-page flex flex-col items-start gap-3 p-5 sm:p-7">
      <h2 className="display flex items-center gap-3 text-24">
        <SpinnerIcon className="spin-slow size-5" />
        {copy.reading}
      </h2>
      <p className="text-16 text-muted">{slow ? copy.slow : copy.readingText}</p>
    </div>
  );
}

const SAID = {
  NO_SPEECH_DETECTED: [copy.nothing, copy.nothingText],
  TOO_SHORT_TO_EVALUATE: [copy.short, copy.shortText],
};

/** It was not judged. What to do next depends on why. */
export function Failure({ debateId, repair, onRetried, onAgain, onWrite }) {
  const work = useWork();
  if (repair.reason === 'safety_stop')
    return (
      <DeviceCard
        title={copy.safety}
        text={copy.safetyText}
        actions={<ActionLink to={`/app/debate/${debateId}/report`}>{copy.back}</ActionLink>}
      />
    );
  const [title, text] = SAID[repair.error_code] ?? [copy.failed, repair.retryable ? copy.failedText : ''];
  const retry = async () => {
    if (await work.post('retry', `/debates/${debateId}/repairs/${repair.id}/retry`)) await onRetried();
  };
  return (
    <DeviceCard
      title={title}
      text={text}
      actions={
        <>
          {repair.retryable && (
            <Button loading={work.busy !== ''} loadingLabel={copy.sending} onClick={() => void retry()}>
              {copy.retry}
            </Button>
          )}
          <Button variant={repair.retryable ? 'secondary' : 'primary'} onClick={onAgain}>
            {copy.fresh}
          </Button>
          <Button variant="ghost" onClick={onWrite}>
            {copy.write}
          </Button>
        </>
      }
    >
      <FormError>{work.error && errorText(work.error)}</FormError>
    </DeviceCard>
  );
}

const Side = ({ title, level, lang, children }) => (
  <div className="min-w-0">
    <h3 className="text-14 text-muted">
      {title}: {levelName(level)}
    </h3>
    <p lang={lang} className="mt-2 text-16 break-words">
      “{children}”
    </p>
  </div>
);

/** Before and now next to each other, what changed, and only now one way to say it (REPAIR-02). */
export function Result({ weak, repair, lang, onAgain, next, back }) {
  const { level_before: before, level_after: after, landed } = repair;
  const title = landed ? copy.landed : after === before ? copy.same : copy.lower;
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  // The waiting card is gone, so a screen reader is taken to the answer.
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <section className="panel rim enter-page flex flex-col gap-6 p-5 sm:p-7">
      <div>
        <h2 ref={heading} tabIndex={-1} className={`display text-28 outline-none ${landed ? 'text-good' : ''}`}>
          {title}
        </h2>
        <p className="mt-1 text-16">
          {fill(copy.levels, { criterion: weak.criterion_name, before: levelName(before), after: levelName(after) })}
        </p>
      </div>
      <div className="grid gap-x-8 gap-y-6 border-t border-hairline pt-5 sm:grid-cols-2">
        <Side title={copy.before} level={before} lang={lang}>
          {weak.quote.text}
        </Side>
        <Side title={copy.after} level={after} lang={lang}>
          {repair.text}
        </Side>
      </div>
      <div className="border-t border-hairline pt-5">
        <h3 className="text-14 text-muted">{copy.changed}</h3>
        <p className="mt-1 text-18">{repair.comment}</p>
      </div>
      {weak.stronger_version && (
        <div className="well p-4">
          <h3 className="text-14 text-muted">{copy.suggestion}</h3>
          <p lang={lang} className="mt-1 text-16">
            {weak.stronger_version}
          </p>
          <p className="mt-2 text-14 text-muted">{copy.suggestionText}</p>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        {next && <ActionLink to={next}>{copy.nextOne}</ActionLink>}
        {onAgain && (
          <Button variant="secondary" onClick={onAgain}>
            {copy.again}
          </Button>
        )}
        {!next && !onAgain && <ActionLink to={back}>{copy.back}</ActionLink>}
      </div>
    </section>
  );
}

/** Tries from before, folded away. */
export function Tries({ attempts, lang }) {
  if (!attempts.length) return null;
  return (
    <Fold closed title={copy.earlier} className="border-t border-hairline">
      <ul className="divide-y divide-hairline">
        {attempts.map((repair) => (
          <li key={repair.id} className="py-3">
            <p className="text-14 text-muted">
              {fill(copy.try, { number: repair.attempt })}: {levelName(repair.level_after)}
            </p>
            <p lang={lang} className="mt-1 text-16 break-words">
              “{repair.text}”
            </p>
            <p className="mt-1 text-14 text-muted">{repair.comment}</p>
          </li>
        ))}
      </ul>
    </Fold>
  );
}
