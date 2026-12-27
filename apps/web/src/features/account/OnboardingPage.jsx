import { useEffect, useRef, useState } from 'react';
import { ActionLink } from '../../app/AppShell.jsx';
import { useSession } from '../../app/session-context.js';
import { Button } from '../../components/ui/Button.jsx';
import { SegmentedControl } from '../../components/ui/choices.jsx';
import { Input } from '../../components/ui/Field.jsx';
import { cx } from '../../lib/cx.js';
import { errorText } from '../../lib/errors.js';
import { checks } from '../../lib/form.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { FormError } from './fields.jsx';

const { onboarding: copy, common, form: words } = messages;
const STEPS = ['name', 'language', 'goal', 'level'];
/** How hard the first debate is, unless somebody picks another level. */
const SUGGESTED = { new: 'beginner', some: 'intermediate', experienced: 'advanced' };

/** Large answers to tap. One or several can be right, so they are radio buttons or checkboxes underneath. */
function Choices({ legend, name, multiple = false, options, value, onChange }) {
  const chosen = (key) => (multiple ? value.includes(key) : value === key);
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className="flex flex-col gap-3">
        {options.map(({ key, label, note, lang }) => (
          <label
            key={key}
            className={cx(
              'motion-press relative flex min-h-touch flex-col justify-center rounded-control border px-5 py-3 text-18',
              'has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-text',
              chosen(key) ? 'border-text bg-raised' : 'border-line-strong bg-well hover:border-muted',
            )}
          >
            <input
              type={multiple ? 'checkbox' : 'radio'}
              name={name}
              checked={chosen(key)}
              onChange={() =>
                onChange(multiple ? (chosen(key) ? value.filter((item) => item !== key) : [...value, key]) : key)
              }
              className="absolute inset-0 size-full cursor-[inherit] appearance-none rounded-control opacity-0"
            />
            <span lang={lang}>{label}</span>
            {note && <span className="text-14 text-muted">{note}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const languages = Object.entries(copy.languages).map(([key, label]) => ({
  key,
  label,
  note: copy.languageNotes[key],
  lang: key,
}));
const entries = (record) => Object.entries(record).map(([key, label]) => ({ key, label }));

/** Four short questions, one at a time. Every one can be skipped, and the answers are kept as they are given (ONB-01). */
export default function OnboardingPage() {
  const { user, session } = useSession();
  const { status, step: reached } = user.onboarding;
  const [step, setStep] = useState(status === 'in_progress' ? Math.min(reached, STEPS.length - 1) : 0);
  const [finished, setFinished] = useState(status === 'completed' || status === 'skipped');
  const [answers, setAnswers] = useState({
    display_name: user.display_name,
    debate_language: user.debate_language,
    goals: user.goals,
    experience_level: user.experience_level,
    difficulty: user.onboarding.recommendation.difficulty,
  });
  const [problem, setProblem] = useState(/** @type {string | undefined} */ (undefined));
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState('');
  const heading = useRef(/** @type {HTMLHeadingElement | null} */ (null));
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [step, finished]);

  const set = (name) => (value) => setAnswers((all) => ({ ...all, [name]: value }));
  const save = async (body) => {
    const { data } = await session.request('/users/me/onboarding', { method: 'PATCH', body });
    session.setUser(data);
  };
  const last = step === STEPS.length - 1;
  const answerOf = () => {
    if (step === 0) return { display_name: answers.display_name.trim() };
    if (step === 1) return { debate_language: answers.debate_language };
    if (step === 2) return { goals: answers.goals };
    return {
      ...(answers.experience_level && { experience_level: answers.experience_level }),
      difficulty: answers.difficulty,
    };
  };
  const go = async (kind, work) => {
    setBusy(kind);
    setFailure('');
    try {
      await work();
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy('');
    }
  };
  const next = (event) => {
    event.preventDefault();
    const found = step === 0 ? checks.text(60)(answers.display_name) : undefined;
    setProblem(found);
    if (found || busy) return;
    void go('next', async () => {
      await save({ status: last ? 'completed' : 'in_progress', step: step + 1, ...answerOf() });
      if (last) setFinished(true);
      else setStep(step + 1);
    });
  };
  const skip = () =>
    go('skip', async () => {
      await save({ status: 'skipped', step });
      setFinished(true);
    });

  if (finished) return <Recommendation user={user} heading={heading} />;
  const { title, text } = copy.steps[STEPS[step]];
  return (
    <div className="page-x flex justify-center py-8 md:py-16">
      <form onSubmit={next} noValidate className="flex w-full max-w-narrow flex-col gap-6">
        <div>
          <p className="text-14 text-muted">{fill(copy.progress, { step: step + 1, total: STEPS.length })}</p>
          <progress aria-hidden="true" value={step + 1} max={STEPS.length} className="steps-bar mt-3 h-1 w-full" />
        </div>
        <div>
          <h1 ref={heading} tabIndex={-1} className="display text-title outline-none">
            {title}
          </h1>
          <p className="mt-2 text-16 text-muted">{text}</p>
        </div>
        {step === 0 && (
          <Input
            label={words.displayName}
            autoComplete="nickname"
            value={answers.display_name}
            onChange={(event) => {
              setProblem(undefined);
              set('display_name')(event.target.value);
            }}
            error={problem}
          />
        )}
        {step === 1 && (
          <Choices
            legend={title}
            name="language"
            options={languages}
            value={answers.debate_language}
            onChange={set('debate_language')}
          />
        )}
        {step === 2 && (
          <Choices
            legend={title}
            name="goals"
            multiple
            options={entries(copy.goals)}
            value={answers.goals}
            onChange={set('goals')}
          />
        )}
        {step === 3 && (
          <>
            <Choices
              legend={title}
              name="level"
              options={entries(copy.levels)}
              value={answers.experience_level}
              onChange={(level) =>
                setAnswers((all) => ({ ...all, experience_level: level, difficulty: SUGGESTED[level] }))
              }
            />
            <SegmentedControl
              label={copy.difficultyLabel}
              options={entries(copy.difficulties).map(({ key, label }) => ({ value: key, label }))}
              value={answers.difficulty}
              onChange={set('difficulty')}
            />
          </>
        )}
        <FormError>{failure}</FormError>
        <div className="flex flex-col gap-3">
          <Button type="submit" loading={busy === 'next'} loadingLabel={common.saving}>
            {last ? copy.finish : common.next}
          </Button>
          <div className="flex justify-between">
            {step > 0 ? (
              <Button variant="ghost" onClick={() => setStep(step - 1)}>
                {common.back}
              </Button>
            ) : (
              <span />
            )}
            <Button variant="ghost" loading={busy === 'skip'} onClick={skip}>
              {copy.skip}
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}

/** What to start with, from the answers (ONB-02). */
function Recommendation({ user, heading }) {
  const { mode, minutes, rounds, difficulty, language } = user.onboarding.recommendation;
  const [before, after] = copy.done.details.split('{language}');
  return (
    <div className="page-x flex justify-center py-8 md:py-16">
      <div className="w-full max-w-narrow">
        <h1 ref={heading} tabIndex={-1} className="display text-title outline-none">
          {copy.done.title}
        </h1>
        <div className="panel rim mt-6 p-6">
          <h2 className="display text-24">{fill(copy.done[mode], { minutes, rounds })}</h2>
          <p className="mt-1 text-14 text-muted">
            {fill(before, { difficulty: copy.difficulties[difficulty] })}
            <span lang={language}>{copy.languages[language]}</span>
            {after}
          </p>
          <p className="mt-4 text-16">{copy.done[`${mode}Text`]}</p>
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <ActionLink to="/app">{copy.done.home}</ActionLink>
          <ActionLink to="/app/settings/debate" variant="secondary">
            {copy.done.settings}
          </ActionLink>
        </div>
      </div>
    </div>
  );
}
