import { useEffect, useRef } from 'react';
import limits from '../../../../../config/limits.json';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { Failed } from '../duo/Trouble.jsx';
import { NotHeard } from '../room/Heard.jsx';
import { speakerName } from '../room/speakers.js';
import { Heard } from './Heard.jsx';
import { Talk } from './Talk.jsx';

const { group: copy, solo } = messages;
const rules = limits.group;

function LastWord({ factor }) {
  const card = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    card.current?.scrollIntoView({ block: 'end' });
  }, []);
  return (
    <div ref={card} className="well w-full max-w-measure p-4">
      <h2 className="display text-20">{copy.summaryTitle}</h2>
      <p className="mt-1 text-16 text-muted">
        {fill(copy.summaryText, { seconds: rules.closing_seconds * factor, count: rules.closing_characters })}
      </p>
    </div>
  );
}

/**
 * The middle of the room: the talk, and what this moment asks of the person.
 * @param {{room: any, moment: string, writer: string | null | undefined, closing: boolean, factor: number, longest: number,
 *   auto: boolean, work: any, steps: any, onAnswer: (target: any) => void, onSpeak?: () => void, onWrite: () => void, onEnd: () => void}} props
 *   `auto` says that what was heard goes out by itself.
 */
export function Moment({ room, moment, writer, closing, factor, longest, auto, work, steps, ...on }) {
  const { debate, turns } = room.data;
  const last = turns.at(-1);
  if (moment === 'not_heard')
    return (
      <NotHeard
        turn={last}
        busy={work.busy === 'retry'}
        onRetry={() => void steps.retry(last)}
        onAgain={on.onSpeak}
        onWrite={on.onWrite}
      />
    );
  if (moment === 'lost')
    return (
      <Failed
        work={work}
        title={fill(copy.lostTitle, { name: speakerName(last.participant) })}
        text={copy.lostText}
        onRetry={() => void steps.retry(last)}
        otherWay={!closing && { label: copy.myTurn, busy: work.busy === 'hand', onClick: () => void steps.hand(true) }}
        onEnd={on.onEnd}
      />
    );
  return (
    <>
      <Talk debate={debate} turns={turns} writer={writer} onAnswer={closing ? undefined : on.onAnswer} />
      {moment === 'hearing' && (
        <p role="status" className="text-16 text-muted">
          {solo.heard.title}
        </p>
      )}
      {moment === 'confirm' && (
        <Heard
          key={last.id}
          turn={last}
          lang={debate.language}
          seconds={rules.confirm_seconds * factor}
          auto={auto}
          max={longest}
          busy={work.busy}
          error={work.error}
          onSend={(content) => void steps.send(last, content)}
          onDiscard={() => void steps.discard(last)}
        />
      )}
      {closing && moment === 'mine' && <LastWord factor={factor} />}
    </>
  );
}
