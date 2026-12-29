import { useEffect, useState } from 'react';
import rubrics from '../../../../../config/rubrics.json';
import { Textarea } from '../../components/ui/Field.jsx';
import { SideBadge } from '../../components/ui/display.jsx';
import { fill } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';

const { solo } = messages;
const SECONDS = { beginner: 30, intermediate: 20, advanced: 10 };

/** The clock runs from the start of the debate, so a reload does not start it again. */
function useCountdown(debate, late) {
  const end = new Date(debate.started_at).getTime() + SECONDS[debate.difficulty] * 1000;
  const [left, setLeft] = useState(() => end - Date.now() - late);
  useEffect(() => {
    const timer = setInterval(() => setLeft(end - Date.now() - late), 250);
    return () => clearInterval(timer);
  }, [end, late]);
  return Math.max(0, Math.ceil(left / 1000));
}

/** Topic, side and a moment to think (PRD 14.1). Nothing starts by itself: the microphone is the person's decision. */
export function Prepare({ debate, late }) {
  const left = useCountdown(debate, late);
  const part = left / SECONDS[debate.difficulty];
  return (
    <div className="enter-page flex w-full max-w-measure flex-col items-center gap-6 text-center">
      <SideBadge side={debate.user_position} label={app.sides[debate.user_position]} />
      <h2 lang={debate.language} className="display text-balance text-title">
        {debate.topic.proposition}
      </h2>
      <div className="flex flex-col items-center gap-3">
        <p aria-hidden="true" className="tabular text-hero">
          {left}
        </p>
        <span aria-hidden="true" className="block h-1 w-figure-sm overflow-hidden rounded-full bg-hairline">
          <span className="bar bar-tick block h-full rounded-full bg-text" style={{ '--part': part }} />
        </span>
        <p role="status" className="text-16 text-muted">
          {left > 0 ? <span className="sr-only">{solo.prepare.title}</span> : solo.prepare.over}
          {left > 0 && <span aria-hidden="true">{fill(solo.prepare.left, { count: left })}</span>}
        </p>
      </div>
    </div>
  );
}

/** Notes that stay on this device, and what the argument is judged on. */
export function Notes({ store, debateId }) {
  const [text, setText] = useState(/** @type {string | null} */ (null));
  const key = `notes:${debateId}`;
  useEffect(() => {
    let over = false;
    store.read(key).then(
      (found) => !over && setText((now) => now ?? found),
      () => !over && setText((now) => now ?? ''),
    );
    return () => {
      over = true;
    };
  }, [store, key]);
  return (
    <div className="flex flex-col gap-8 md:p-6">
      <Textarea
        label={solo.prepare.notes}
        helper={solo.prepare.notesHelp}
        rows={7}
        maxLength={2000}
        value={text ?? ''}
        onChange={(event) => {
          setText(event.target.value);
          void store.write(key, event.target.value).catch(() => {});
        }}
      />
      <section aria-label={solo.prepare.judged}>
        <h2 className="display text-18">{solo.prepare.judged}</h2>
        <dl className="mt-3 divide-y divide-hairline">
          {rubrics.modes.solo.map(({ key: criterion, name }) => (
            <div key={criterion} className="py-3">
              <dt className="text-14 font-medium">{name}</dt>
              <dd className="text-14 text-muted">{solo.judged[criterion]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
