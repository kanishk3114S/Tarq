import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';

const { streak: copy } = messages;

/** What is true about today, without pressure. A streak that ended is said once, in one neutral sentence (STREAK-04). */
function sentenceOf({ current, done_today: done, freeze_used: frozen, lost, best }) {
  if (lost) return fill(copy.lost, { count: lost, best });
  if (frozen) return copy.frozen;
  if (!current) return copy.none;
  return done ? copy.done : copy.open;
}

export const StreakLine = ({ streak }) => (
  <div className="mt-2">
    <p className="flex items-baseline gap-2">
      <span className="tabular text-28">{streak.current}</span>
      <span className="text-14 text-muted">{streak.current === 1 ? copy.day : copy.days}</span>
    </p>
    <p className="mt-1 text-14 text-muted">{sentenceOf(streak)}</p>
  </div>
);
