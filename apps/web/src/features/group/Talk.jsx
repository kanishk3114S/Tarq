import { useEffect, useRef } from 'react';
import { MessageBubble, ModeratorLine } from '../../components/debate/talk.jsx';
import { SpinnerIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { useSlow } from '../room/Heard.jsx';
import { sideOf, speakerName } from '../room/speakers.js';
import { isAnswerable, quoteFrom, recentOf } from './moment.js';

const { group: copy, duo } = messages;
const SLOW_MS = 8000;

/** Answer a message, or a part of it that is marked (GROUP-05). @param {{turn: any, onAnswer: (target: any) => void}} props */
export function Answers({ turn, onAnswer }) {
  if (!isAnswerable(turn)) return null;
  const name = speakerName(turn.participant);
  // Pressing a button would lose what is marked.
  const keep = (event) => event.preventDefault();
  const button = (label, about, quoted) => (
    <Button
      variant="ghost"
      className="px-3 text-14"
      aria-label={about}
      onMouseDown={keep}
      onClick={() =>
        onAnswer({ turn, quote: quoted ? quoteFrom(turn.content, String(window.getSelection() ?? '')) : null })
      }
    >
      {label}
    </Button>
  );
  return (
    <>
      {button(copy.reply, fill(copy.replyTo, { name }), false)}
      {button(copy.quote, fill(copy.quoteOf, { name }), true)}
    </>
  );
}

/** Real work, never a pretence: this stands here exactly as long as the server is writing (GROUP-09). */
function Writing({ name, isOpening }) {
  const slow = useSlow(true, SLOW_MS);
  return (
    <p role="status" className="enter-fade flex items-center gap-2 text-16 text-muted">
      <SpinnerIcon className="spin-slow size-4" />
      {name ? fill(copy.writing, { name }) : isOpening ? copy.setting : copy.deciding}
      {slow && <span className="text-warn">{duo.slow}</span>}
    </p>
  );
}

/**
 * What was said since the person last spoke, and who is writing now.
 * @param {{debate: any, turns: any[], writer: string | null | undefined, onAnswer?: (target: any) => void}} props
 *   `writer` is who writes, or null while nobody has begun. Without it, nobody writes.
 */
export function Talk({ debate, turns, writer, onAnswer }) {
  const shown = recentOf(turns);
  const end = useRef(/** @type {HTMLDivElement | null} */ (null));
  const newest = `${shown.at(-1)?.id}${writer}`;
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [newest]);
  return (
    <div className="flex w-full max-w-measure flex-col gap-4">
      <div aria-live="polite" aria-label={copy.talk} role="group" className="flex flex-col gap-4">
        {shown.map((turn) =>
          turn.participant === 'moderator' ? (
            <ModeratorLine
              key={turn.id}
              name={speakerName(turn.participant)}
              lang={debate.language}
              text={turn.content}
            />
          ) : (
            <MessageBubble
              key={turn.id}
              own={turn.participant === 'user'}
              side={sideOf(turn.participant, debate.user_position)}
              speaker={speakerName(turn.participant)}
              lang={debate.language}
              sentences={[turn.content]}
              quote={turn.quote}
              actions={onAnswer && isAnswerable(turn) ? <Answers turn={turn} onAnswer={onAnswer} /> : null}
            />
          ),
        )}
      </div>
      {writer !== undefined && <Writing key={writer} isOpening={!turns.length} name={writer && speakerName(writer)} />}
      <div ref={end} />
    </div>
  );
}
