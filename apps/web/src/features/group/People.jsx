import { Avatar } from '../../components/ui/display.jsx';
import { AgainstMark, ExploreMark, ForMark } from '../../components/icons.jsx';
import { cx } from '../../lib/cx.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';
import { AGENTS, sideOf, speakerName } from '../room/speakers.js';

const { group: copy } = messages;
const SIDES = {
  for: { Mark: ForMark, look: 'text-for' },
  against: { Mark: AgainstMark, look: 'text-against' },
  explore: { Mark: ExploreMark, look: 'text-muted' },
};

/**
 * The three who argue, side by side also on a phone, and what each is doing, in words (ROOM-01). The person has the warm
 * white ring (ROOM-06).
 * @param {{side: 'for' | 'against' | 'explore', floor: string | null, status: Record<string, string>}} props
 */
export function People({ side, floor, status }) {
  return (
    <ul aria-label={copy.people} className="mx-auto grid w-full max-w-measure grid-cols-3 gap-1 sm:gap-4">
      {['user', ...AGENTS].map((participant) => {
        const own = participant === 'user';
        const holds = sideOf(participant, side);
        const { Mark, look } = SIDES[holds];
        const active = floor === participant;
        return (
          <li
            key={participant}
            aria-current={active || undefined}
            className={cx(
              'motion-press flex min-w-0 items-center gap-1 rounded-control p-1 sm:gap-2 sm:p-2',
              active && 'bg-raised shadow-rim',
            )}
          >
            <Avatar
              name={speakerName(participant)}
              kind={own ? 'person' : holds}
              className="size-8 text-14 sm:size-touch sm:text-18"
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-14 font-medium sm:text-16">
                {speakerName(participant)}
                <Mark className={cx('size-3 shrink-0', look)} />
                <span className="text-14 font-normal max-md:sr-only">{app.sides[holds]}</span>
              </span>
              <span className={cx('block whitespace-nowrap text-12 sm:text-14', active ? 'text-text' : 'text-muted')}>
                {status[participant]}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
