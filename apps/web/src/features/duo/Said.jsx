import { useEffect, useRef, useState } from 'react';
import { MessageBubble, ModeratorLine } from '../../components/debate/talk.jsx';
import { Button } from '../../components/ui/Button.jsx';
import messages from '../../messages/room.en.json';
import { sideOf, speakerName } from '../room/speakers.js';

const { duo } = messages;
const NEAR = 80;

/**
 * Everything that was said, in order. It never moves while somebody reads further up (DUO-14).
 * @param {{debate: any, turns: any[], sides?: Record<string, string>, actions?: (turn: any) => import('react').ReactNode, empty?: string}} props
 */
export function Said({ debate, turns, sides = {}, actions, empty = duo.empty }) {
  const list = useRef(/** @type {HTMLDivElement | null} */ (null));
  const [away, setAway] = useState(false);
  const shown = turns.filter(({ content, state }) => content && state !== 'cancelled');
  const size = shown.reduce((sum, { content }) => sum + content.length, 0);
  const down = (behavior) => {
    const box = list.current;
    if (box) box.scrollTo({ top: box.scrollHeight, behavior });
  };
  useEffect(() => {
    if (!away) down('instant');
  }, [size, away]);
  return (
    <div className="relative h-full">
      <div
        ref={list}
        role="log"
        aria-label={duo.transcript}
        // Reading by keyboard needs the focus.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onScroll={({ currentTarget: box }) => setAway(box.scrollHeight - box.scrollTop - box.clientHeight > NEAR)}
        className="said flex flex-col gap-5 overflow-y-auto overscroll-contain md:p-6"
      >
        {shown.length === 0 && <p className="text-16 text-muted">{empty}</p>}
        {shown.map((turn) => {
          const { participant } = turn;
          if (participant === 'moderator')
            return (
              <ModeratorLine key={turn.id} name={speakerName(participant)} lang={debate.language} text={turn.content} />
            );
          return (
            <MessageBubble
              key={turn.id}
              own={participant === 'user'}
              side={sides[participant] ?? sideOf(participant, debate.user_position)}
              speaker={speakerName(participant)}
              quote={turn.quote}
              lang={debate.language}
              sentences={[turn.content]}
              actions={actions?.(turn)}
            />
          );
        })}
      </div>
      {away && (
        <div className="absolute inset-x-0 bottom-4 flex justify-center">
          <Button variant="secondary" className="enter-pop bg-raised" onClick={() => down('smooth')}>
            {duo.latest}
          </Button>
        </div>
      )}
    </div>
  );
}
