import { CriterionBar } from '../../components/scoring/SkillBar.jsx';
import { cx } from '../../lib/cx.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/room.en.json';
import { Part } from './Notes.jsx';

const { report: copy } = messages;

/** Every criterion with its weight, its level and the reason for it (SCORE-01). Nothing is hidden behind a click. */
export function Criteria({ evaluation, lang }) {
  return (
    <Part title={copy.criteria}>
      <ul className="divide-y divide-hairline">
        {evaluation.criteria.map(({ key, name, weight, level, level_name: levelName, reason, quotes, improvement }) => (
          <li key={key} className="py-4">
            {level === null ? (
              <p className="flex justify-between gap-4 text-16">
                <span className="font-medium">{name}</span>
                <span className="text-muted">{copy.noScore}</span>
              </p>
            ) : (
              <CriterionBar
                name={name}
                weight={fill(copy.weight, { weight })}
                level={level}
                levelName={levelName ?? ''}
              />
            )}
            <p className="mt-2 text-16 text-muted">{reason}</p>
            {quotes.slice(0, 2).map((quote) => (
              <blockquote
                key={quote.segment_id + quote.text}
                lang={lang}
                className="mt-2 border-l border-line-strong pl-4 text-14"
              >
                “{quote.text}”
              </blockquote>
            ))}
            {improvement && (
              <p className="mt-2 text-16">
                <span className="font-medium">{copy.improve}</span> <span className="text-muted">{improvement}</span>
              </p>
            )}
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** This try beside the last one. A difference inside the noise band is never called better or worse (SOLO-10, TRUST-02). */
export function Comparison({ evaluation }) {
  const { previous, noise_band: band, overall } = evaluation;
  if (!previous) return null;
  const words = { same: copy.compareSame, up: copy.compareUp, down: copy.compareDown, not_comparable: copy.compareNot };
  const before = new Map(previous.criteria.map(({ key, score }) => [key, score]));
  return (
    <Part title={copy.compare}>
      <p role="note" className="text-16">
        {fill(words[previous.change], { band: Math.round(band), before: previous.overall, now: overall })}
      </p>
      {previous.comparable && (
        <table className="mt-4 w-full text-14">
          <thead className="text-muted">
            <tr>
              <td />
              <th scope="col" className="py-2 text-end font-normal">
                {copy.then}
              </th>
              <th scope="col" className="py-2 pl-4 text-end font-normal">
                {copy.now}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {evaluation.criteria.map(({ key, name, score }) => {
              const old = before.get(key) ?? null;
              const clear = old !== null && score !== null && Math.abs(score - old) > band;
              return (
                <tr key={key}>
                  <th scope="row" className="py-2 pr-4 text-start text-16 font-normal">
                    {name}
                  </th>
                  <td className="tabular text-end text-muted">{old === null ? copy.noScore : Math.round(old)}</td>
                  <td className={cx('tabular pl-4 text-end', clear ? 'text-16 font-medium' : 'text-muted')}>
                    {score === null ? copy.noScore : Math.round(score)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Part>
  );
}
