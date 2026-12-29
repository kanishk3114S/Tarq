import { useMemo, useState } from 'react';
import rubrics from '../../../../../config/rubrics.json';
import { useRead } from '../../app/useRead.js';
import { SkillBar } from '../../components/scoring/SkillBar.jsx';
import { TrendChart } from '../../components/scoring/TrendChart.jsx';
import { SegmentedControl } from '../../components/ui/choices.jsx';
import { Select } from '../../components/ui/Field.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import publicMessages from '../../messages/en.json';
import { Loaded } from '../settings/parts.jsx';

const { progress: copy, modes: modeNames } = messages;
const { common, landing } = publicMessages;
const NAMES = Object.fromEntries(rubrics.modes.solo.map(({ skill, name }) => [skill, name]));
const day = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' });

/** Two debates on one day must not look like one. @param {{scored_at: string}[]} rows */
const labelled = (rows) =>
  rows.map((row, index) => ({ ...row, label: `${index + 1}, ${day.format(new Date(row.scored_at))}` }));

function Line({ title, rows, valueOf, band, mode }) {
  const points = useMemo(
    () => labelled(rows).map((row) => ({ label: row.label, value: valueOf(row), version: row.evaluator_version })),
    [rows, valueOf],
  );
  if (points.length < 2)
    return <p className="text-16 text-muted">{fill(points.length === 1 ? copy.few : copy.none, { mode })}</p>;
  return <TrendChart key={title} tall title={title} points={points} band={band} messages={landing.progress.trend} />;
}
const overall = (row) => row.overall;
const score = (row) => row.score;

/** One line per mode and one per skill, never an average of modes (D-07, SKILL-01 to SKILL-03). */
function Shown({ skills, progress }) {
  const played = Object.keys(progress.modes).filter((mode) => progress.modes[mode].length > 0);
  const [mode, setMode] = useState(played[0] ?? 'solo');
  const known = progress.skill_points.filter(({ points }) => points.length > 1);
  const [skill, setSkill] = useState(skills.weakest ?? known[0]?.skill);
  const picked = known.find((row) => row.skill === skill);
  return (
    <div className="flex flex-col gap-10">
      <Surface as="section" aria-label={copy.title} className="p-5 sm:p-7">
        {played.length > 1 && (
          <div className="mb-6">
            <SegmentedControl
              label={copy.mode}
              hideLabel
              value={mode}
              onChange={setMode}
              options={played.map((value) => ({ value, label: modeNames[value] }))}
            />
          </div>
        )}
        <Line
          title={fill(copy.overall, { mode: modeNames[mode] })}
          rows={progress.modes[mode]}
          valueOf={overall}
          band={progress.noise_band}
          mode={modeNames[mode]}
        />
      </Surface>
      <div className="grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-labelledby="skills">
          <h2 id="skills" className="display text-24">
            {copy.skills}
          </h2>
          <ul className="mt-4">
            {skills.skills.map(({ skill: key, value, needed }) => (
              <li key={key}>
                <SkillBar
                  name={NAMES[key]}
                  value={value}
                  debatesNeeded={needed}
                  levelNames={common.levels}
                  messages={landing.progress}
                />
              </li>
            ))}
          </ul>
          {skills.strongest ? (
            <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-14">
              <dt className="text-muted">{copy.strongest}</dt>
              <dd>{NAMES[skills.strongest]}</dd>
              <dt className="text-muted">{copy.weakest}</dt>
              <dd>{NAMES[skills.weakest]}</dd>
            </dl>
          ) : (
            skills.skills.filter(({ value }) => value !== null).length >= 4 && (
              <p className="mt-4 text-14 text-muted">{copy.close}</p>
            )
          )}
        </section>
        {picked && (
          <section aria-label={NAMES[skill]}>
            <Select
              label={copy.skill}
              value={skill}
              onChange={(event) => setSkill(event.target.value)}
              options={known.map(({ skill: value }) => ({ value, label: NAMES[value] }))}
            />
            <div className="mt-6">
              <Line title={NAMES[skill]} rows={picked.points} valueOf={score} band={progress.noise_band} mode="" />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

export function Trends() {
  const skills = useRead(['analytics', 'skills'], '/analytics/skills');
  const progress = useRead(['analytics', 'progress'], '/analytics/progress');
  return (
    <Loaded query={skills}>
      {(current) => <Loaded query={progress}>{(lines) => <Shown skills={current} progress={lines} />}</Loaded>}
    </Loaded>
  );
}
