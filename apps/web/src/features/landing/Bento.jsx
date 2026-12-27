import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import rubrics from '../../../../../config/rubrics.json';
import {
  AgainstMark,
  ArrowUpRightIcon,
  LevelsIcon,
  MicIcon,
  QuoteIcon,
  ReportIcon,
  SumIcon,
  TranscriptIcon,
} from '../../components/icons.jsx';
import { ScoreDial } from '../../components/scoring/ScoreDial.jsx';
import { CriterionBar, SkillBar } from '../../components/scoring/SkillBar.jsx';
import { TrendChart } from '../../components/scoring/TrendChart.jsx';
import { SegmentedControl, Switch } from '../../components/ui/choices.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { Reveal, Surface } from '../../components/ui/InteractiveSurface.jsx';
import { cx } from '../../lib/cx.js';
import { fill } from '../../lib/format.js';
import { reducedMotion } from '../../lib/motion.js';
import { onEnter } from '../../lib/on-screen.js';
import messages from '../../messages/en.json';
import { EXAMPLE_LEVELS, EXAMPLE_SCORE, EXAMPLE_SKILLS, EXAMPLE_TREND, NOISE_BAND } from './example-data.js';

const { landing, common } = messages;
const { bento, sample, progress } = landing;
const MODES = Object.fromEntries(landing.modes.items.map(({ key, name }) => [key, name]));

const CORNER =
  'motion-press pull -mr-2 -mt-2 inline-flex size-touch shrink-0 items-center justify-center rounded-full bg-raised text-muted shadow-rim hover:text-text active:scale-97';

function Cell({ title, example = false, corner, className, children, delay }) {
  return (
    <Reveal delay={delay} className={cx('min-w-0', className)}>
      <Surface as="article" className="flex h-full flex-col p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <h3 className="display text-20">{title}</h3>
          {example && <Badge>{common.example}</Badge>}
          {corner}
        </div>
        {children}
      </Surface>
    </Reveal>
  );
}

function Score({ className }) {
  const shown = ['logic', 'evidence', 'counterargument'];
  return (
    <Cell example title={bento.score.title} className={className}>
      <div className="mx-auto mt-8 w-4/5">
        <ScoreDial
          animate
          score={EXAMPLE_SCORE}
          levelNames={common.levels}
          messages={{ outOf: sample.outOf, label: sample.scoreLabel }}
        />
      </div>
      <div className="mt-8 flex grow flex-col justify-evenly gap-5">
        {rubrics.modes.solo
          .filter(({ key }) => shown.includes(key))
          .map(({ key, name, weight }) => {
            const [level] = EXAMPLE_LEVELS[key];
            return (
              <CriterionBar
                key={key}
                name={name}
                weight={fill(bento.score.weight, { weight })}
                level={level}
                levelName={fill(bento.score.level, { level: common.levels[level - 1], number: level })}
              />
            );
          })}
      </div>
      <p className="pt-8 text-14 text-muted">{bento.score.text}</p>
    </Cell>
  );
}

/** Shows each language once by itself, ends where it began within five seconds, and stops when touched. */
function Languages({ className, delay }) {
  const { samples, speaker } = bento.languages;
  const [picked, setPicked] = useState(0);
  const box = useRef(null);
  const stop = useRef(() => {});
  useEffect(() => {
    let timers = [];
    const unwatch = onEnter(box.current, () => {
      if (reducedMotion()) return;
      timers = [1, 2, 3].map((turn) => setTimeout(() => setPicked(turn % samples.length), turn * 1500));
    });
    stop.current = () => timers.forEach(clearTimeout);
    return () => {
      unwatch();
      stop.current();
    };
  }, [samples.length]);
  const halt = () => stop.current();
  return (
    <Cell title={bento.languages.title} className={className} delay={delay}>
      <div ref={box} onPointerEnter={halt} onFocus={halt} className="mt-5 flex grow flex-col gap-5">
        <SegmentedControl
          hideLabel
          label={bento.languages.label}
          value={String(picked)}
          onChange={(value) => {
            halt();
            setPicked(Number(value));
          }}
          options={samples.map(({ name }, index) => ({ value: String(index), label: name }))}
        />
        <div className="well flex grow flex-col justify-center p-5">
          <p className="flex items-center gap-2 text-14 text-muted">
            <AgainstMark className="size-3 text-against" />
            {speaker}
          </p>
          <div className="mt-2 grid items-start">
            {samples.map(({ name, lang, text }, index) => (
              <p
                key={name}
                lang={lang}
                aria-hidden={index !== picked}
                className={cx(
                  'motion-fade display col-start-1 row-start-1 text-24',
                  index !== picked && 'invisible opacity-0',
                )}
              >
                {text}
              </p>
            ))}
          </div>
        </div>
      </div>
    </Cell>
  );
}

function Privacy({ className, delay }) {
  const [keep, setKeep] = useState(false);
  return (
    <Cell example title={bento.privacy.title} className={className} delay={delay}>
      <div className="well mt-5 p-4">
        <Switch label={bento.privacy.switch} checked={keep} onChange={setKeep} />
        <p role="status" className="mt-1 text-14 text-muted">
          {keep ? bento.privacy.on : bento.privacy.off}
        </p>
      </div>
      <p className="mt-auto pt-5 text-14 text-muted">{bento.privacy.note}</p>
    </Cell>
  );
}

const STEP_ICONS = {
  voice: MicIcon,
  transcript: TranscriptIcon,
  levels: LevelsIcon,
  quotes: QuoteIcon,
  code: SumIcon,
  report: ReportIcon,
};
/** The steps light up one after the other, once. */
function Pipeline({ className, delay }) {
  const { steps, text, link, title } = bento.pipeline;
  const list = useRef(null);
  useEffect(
    () =>
      onEnter(list.current, () => {
        if (reducedMotion()) return;
        for (const [index, tile] of Array.from(list.current?.querySelectorAll('[data-tile]') ?? []).entries())
          tile.animate?.([{ opacity: 0.25, transform: 'scale(0.92)' }, {}], {
            duration: 420,
            delay: 250 + index * 220,
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            fill: 'backwards',
          });
      }),
    [],
  );
  return (
    <Cell
      title={title}
      className={className}
      delay={delay}
      corner={
        <Link to="/how-scoring-works" aria-label={link} data-follow="" className={CORNER}>
          <ArrowUpRightIcon className="size-5" />
        </Link>
      }
    >
      <ol ref={list} className="mt-6 grid gap-x-2 gap-y-4 sm:grid-cols-6">
        {steps.map(({ key, name, text: detail }) => {
          const Icon = STEP_ICONS[key];
          return (
            <li key={key} className="step flex items-center gap-4 sm:flex-col sm:items-start sm:gap-3">
              <span
                data-tile=""
                className="inline-flex size-12 shrink-0 items-center justify-center rounded-inner bg-raised shadow-rim"
              >
                <Icon className="size-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-14 font-medium">{name}</span>
                <span className="block text-12 text-muted">{detail}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <p className="mt-auto max-w-measure pt-6 text-14 text-muted">{text}</p>
    </Cell>
  );
}

const Trend = ({ className }) => (
  <Cell example title={bento.trend.title} className={className}>
    <p className="mt-2 max-w-measure text-14 text-muted">{bento.trend.text}</p>
    <div className="mt-6">
      <TrendChart tall title={progress.trendTitle} points={EXAMPLE_TREND} band={NOISE_BAND} messages={progress.trend} />
    </div>
  </Cell>
);

function Skills({ className, delay }) {
  const [mode, setMode] = useState('solo');
  const trained = new Set(rubrics.modes[mode].map(({ skill }) => skill));
  const name = (key) => rubrics.modes.solo.find((criterion) => criterion.skill === key).name;
  return (
    <Cell example title={bento.skills.title} className={className} delay={delay}>
      <p className="mt-2 text-14 text-muted">{bento.skills.text}</p>
      <div className="mt-5">
        <SegmentedControl
          hideLabel
          label={bento.skills.label}
          value={mode}
          onChange={setMode}
          options={Object.entries(MODES).map(([value, label]) => ({ value, label }))}
        />
      </div>
      <ul className="mt-4">
        {EXAMPLE_SKILLS.map(({ key, value, debatesNeeded }) => (
          <li key={key}>
            <SkillBar
              name={name(key)}
              value={value}
              quiet={!trained.has(key)}
              debatesNeeded={debatesNeeded}
              levelNames={common.levels}
              messages={progress}
            />
            {trained.has(key) && <span className="sr-only">{bento.skills.trained}</span>}
          </li>
        ))}
      </ul>
    </Cell>
  );
}

/** What stands behind a score, as six small working parts. Weights and skills come from config/rubrics.json. */
export function Bento() {
  const { scoring } = landing;
  return (
    <section aria-labelledby="scoring-title" className="later page-x py-16 md:py-24">
      <h2 id="scoring-title" className="display text-title">
        {scoring.title.map((line) => (
          <span key={line} className="block">
            {line}{' '}
          </span>
        ))}
      </h2>
      <p className="mt-3 max-w-measure text-16 text-muted">{scoring.text}</p>
      <div data-follow="" className="spotlight mt-8 grid gap-4 sm:grid-cols-2 md:grid-cols-12">
        <Score className="sm:row-span-2 md:col-span-4" />
        <Languages className="md:col-span-5" delay={60} />
        <Privacy className="md:col-span-3" delay={120} />
        <Pipeline className="sm:col-span-2 md:col-span-8" delay={60} />
        <Trend className="sm:col-span-2 md:col-span-7" />
        <Skills className="sm:col-span-2 md:col-span-5" delay={60} />
      </div>
    </section>
  );
}
