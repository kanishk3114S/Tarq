import { ScoreDial } from '../../components/scoring/ScoreDial.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { MAX_SCORE } from '../../components/scoring/levels.js';
import { fill } from '../../lib/format.js';
import publicMessages from '../../messages/en.json';
import messages from '../../messages/room.en.json';

const { report: copy } = messages;

/** The verdict in one sentence, the number, and what limits it (PRD 11.1, blocks 1 and 2). */
export function Score({ evaluation }) {
  const { overall, report } = evaluation;
  return (
    <header className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-10">
      <p className="display grow text-24 sm:text-28">{report.verdict}</p>
      <div className="w-figure-sm shrink-0 self-center">
        <ScoreDial
          animate
          score={overall}
          levelNames={publicMessages.common.levels}
          messages={{ outOf: fill(copy.outOf, { max: MAX_SCORE }), label: copy.score }}
        />
      </div>
    </header>
  );
}

const Limit = ({ label }) => (
  <li className="flex flex-wrap items-center gap-x-3 gap-y-1 text-14 text-muted">
    <Badge tone="warn">{copy.labels[label]}</Badge>
    {copy.labelTexts[label]}
  </li>
);

export const Limits = ({ labels }) =>
  labels.length > 0 && (
    <ul className="flex flex-col gap-2">
      {labels.map((label) => (
        <Limit key={label} label={label} />
      ))}
    </ul>
  );
