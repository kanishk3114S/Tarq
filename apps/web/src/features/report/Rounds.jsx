import { AlertIcon, CheckIcon } from '../../components/icons.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { cx } from '../../lib/cx.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { speakerName } from '../room/speakers.js';
import { Part } from './Notes.jsx';

const { report: copy } = messages;
const TAGS = {
  strong: { look: 'border-good text-good', Icon: CheckIcon },
  solid: { look: 'border-line-strong text-text', Icon: null },
  missed: { look: 'border-warn text-warn', Icon: AlertIcon },
  off_topic: { look: 'border-bad text-bad', Icon: AlertIcon },
};
const LONG = 220;
const short = (text) => (text.length > LONG ? `${text.slice(0, text.lastIndexOf(' ', LONG))}...` : text);

/** Turn by turn: what the others did, what you said, and how it met the point (PRD 10.3). */
export function Rounds({ evaluation, turns, lang }) {
  const labelOf = Object.fromEntries(evaluation.turns.map(({ label, turn_id: id }) => [id, label]));
  const tagOf = Object.fromEntries(evaluation.turn_tags.map((tag) => [tag.turn_id, tag]));
  const shown = turns.filter(({ content, state }) => content && state !== 'cancelled');
  return (
    <Part title={copy.timeline}>
      <ol aria-label={copy.timeline} className="border-l border-hairline">
        {shown.map((turn) => {
          const own = turn.participant === 'user';
          const tag = own ? tagOf[labelOf[turn.id]] : null;
          const { look, Icon } = TAGS[tag?.tag] ?? { look: 'border-line-strong', Icon: null };
          const round = turn.is_closing
            ? copy.closing
            : turn.round
              ? fill(copy.round, { round: turn.round })
              : messages.frame.opening;
          return (
            <li key={turn.id} className="relative py-4 pl-6">
              <span
                aria-hidden="true"
                className={cx(
                  'absolute -left-1 top-6 size-2 rotate-45 border',
                  own ? 'bg-canvas' : 'bg-line-strong',
                  look,
                )}
              />
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-14">
                <span className="font-medium">{speakerName(turn.participant)}</span>
                <span className="tabular text-muted">{round}</span>
                {tag && (
                  <span className={cx('inline-flex items-center gap-1 font-medium', look)}>
                    {Icon && <Icon className="size-4" />}
                    {copy.tags[tag.tag]}
                  </span>
                )}
                {!own && turn.move && <Badge>{copy.moves[turn.move] ?? turn.move}</Badge>}
              </p>
              <p lang={lang} className={cx('mt-2 text-16', !own && 'text-muted')}>
                {short(turn.content)}
              </p>
              {tag && <p className="mt-2 border-l border-line-strong pl-4 text-14 text-muted">{tag.note}</p>}
            </li>
          );
        })}
      </ol>
      <p className="mt-3 text-14 text-muted">{copy.timelineNote}</p>
    </Part>
  );
}
