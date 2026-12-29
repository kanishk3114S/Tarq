import { useState } from 'react';
import { ActionLink } from '../../app/AppShell.jsx';
import { useRead } from '../../app/useRead.js';
import { LevelsIcon, ProgressIcon, ReportIcon } from '../../components/icons.jsx';
import { SKILL_NAMES } from '../../components/scoring/skills.js';
import { SkillBar } from '../../components/scoring/SkillBar.jsx';
import { TrendChart } from '../../components/scoring/TrendChart.jsx';
import { Switch } from '../../components/ui/choices.jsx';
import { Badge, EmptyState } from '../../components/ui/display.jsx';
import { Tabs } from '../../components/ui/overlays.jsx';
import { Surface } from '../../components/ui/InteractiveSurface.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/insights.en.json';
import publicMessages from '../../messages/en.json';
import { EXAMPLE_SKILLS, EXAMPLE_TREND, NOISE_BAND } from '../landing/example-data.js';
import { Failed, Loaded } from '../settings/parts.jsx';
import { ScoredSteps } from '../debates/ScoredSteps.jsx';
import { Speech } from './Speech.jsx';
import { Mix, Trends } from './Trends.jsx';

const { progress } = messages;
const { common, landing } = publicMessages;
const ICONS = { trend: ProgressIcon, skills: LevelsIcon, noise: ReportIcon };

/** What there will be to see, so the way there has a reason. */
const Ahead = () => (
  <section aria-labelledby="ahead">
    <h2 id="ahead" className="display text-24">
      {progress.ahead.title}
    </h2>
    <ul className="stagger mt-4 grid gap-4 sm:grid-cols-3">
      {progress.ahead.items.map(({ key, name, text }) => {
        const Icon = ICONS[key];
        return (
          <Surface as="li" key={key} className="lift p-5 sm:p-6">
            <Icon className="size-6 text-muted" />
            <h3 className="display mt-6 text-20">{name}</h3>
            <p className="mt-2 text-14 text-muted">{text}</p>
          </Surface>
        );
      })}
    </ul>
  </section>
);

/** The made up numbers of the landing page, only on request and with their label (principle 4). */
function Preview() {
  const [shown, setShown] = useState(false);
  return (
    <Surface as="section" aria-label={progress.preview.label} className="p-5 sm:p-7">
      <Switch label={progress.preview.label} description={progress.preview.text} checked={shown} onChange={setShown} />
      {shown && (
        <div className="enter-page mt-6">
          <Badge>{common.example}</Badge>
          <div className="mt-4 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <TrendChart
              tall
              title={landing.progress.trendTitle}
              points={EXAMPLE_TREND}
              band={NOISE_BAND}
              messages={landing.progress.trend}
            />
            <ul>
              {EXAMPLE_SKILLS.map(({ key, value, debatesNeeded }) => (
                <li key={key}>
                  <SkillBar
                    name={SKILL_NAMES[key]}
                    value={value}
                    debatesNeeded={debatesNeeded}
                    levelNames={common.levels}
                    messages={landing.progress}
                  />
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Surface>
  );
}

/** Nothing here is made up: until there are trends, it says what they need (PRD 22, "No fake numbers"). */
function Reasoning() {
  const query = useRead(['dashboard'], '/dashboard');
  return (
    <Loaded query={query}>
      {({ skills }) => {
        if (!skills.ok) return <Failed error={null} onRetry={() => query.refetch()} retrying={query.isFetching} />;
        const { scored_debates: count, needed } = skills.data;
        if (count >= needed)
          return (
            <div className="flex flex-col gap-12">
              <Trends />
              <Mix />
            </div>
          );
        return (
          <div className="flex flex-col gap-10">
            <EmptyState
              title={fill(progress.empty.title, { needed })}
              text={progress.empty.text}
              action={
                <div className="flex flex-col items-start gap-6">
                  <div className="w-full">
                    <ScoredSteps count={count} needed={needed} />
                  </div>
                  <ActionLink to="/app/debate/new">{progress.empty.action}</ActionLink>
                </div>
              }
            />
            <Ahead />
            <Preview />
          </div>
        );
      }}
    </Loaded>
  );
}

/** What a score is about and how somebody speaks are two things, so they never share a view (SPEECH-02). */
export default function ProgressPage() {
  return (
    <div className="page-x py-8">
      <h1 className="display text-title">{progress.title}</h1>
      <div className="mt-6">
        <Tabs
          label={progress.tabs.label}
          tabs={[
            { value: 'reasoning', label: progress.tabs.reasoning, content: <Reasoning /> },
            { value: 'speech', label: progress.tabs.speech, content: <Speech /> },
          ]}
        />
      </div>
    </div>
  );
}
