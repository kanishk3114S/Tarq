import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { Button } from '../../components/ui/Button.jsx';
import { SegmentedControl, Switch } from '../../components/ui/choices.jsx';
import { SideBadge, Skeleton } from '../../components/ui/display.jsx';
import { SideLight, Surface } from '../../components/ui/InteractiveSurface.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { FormError } from '../account/fields.jsx';
import { Loaded } from '../settings/parts.jsx';
import { SetupFields, personalityFor } from './SetupFields.jsx';
import { TopicSection } from './TopicSection.jsx';
import { useChoices, useSaveSetup } from './useSetup.js';
import { choicesOf, quotaText } from './words.js';

const { setup: copy, modes, home } = messages;
const options = (labels) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** A topic from the list, from a check or from a saved setup, in one shape. */
const fromCatalogue = (topic, language) => ({
  ...topic,
  title: topic.titles[language],
  unreviewed: language !== 'en' && topic.needs_native_review,
});

/** The topic of this page: the person's own, one from the address, or a random one (TOPIC-04). */
function useTopic({ params, setParams, difficulty, draft }) {
  const { session } = useSession();
  const queries = useQueryClient();
  const [own, setOwn] = useState(/** @type {any} */ (null));
  const [turn, setTurn] = useState(draft ? 0 : 1);
  // Changing the difficulty changes the next topic, not the one somebody is looking at.
  const [asked, setAsked] = useState(difficulty);
  const id = params.get('topic');
  const read = async (path, signal) => (await session.request(path, { signal })).data;
  const picked = useRead(['topic', id], `/topics/${encodeURIComponent(id ?? '')}`, { enabled: id !== null });
  const random = useRead(['random-topic', asked, turn], '', {
    enabled: id === null && !own && turn > 0,
    staleTime: Number.POSITIVE_INFINITY,
    queryFn: async ({ signal }) => {
      const before = queries.getQueryData(['random-topic', asked, turn - 1]);
      const path = `/topics/random?difficulty=${asked}`;
      const found = await read(path, signal);
      return found.id === before?.id ? read(path, signal) : found;
    },
  });
  const query = id === null ? random : picked;
  const setId = (next) => {
    const all = new URLSearchParams(params);
    if (next) all.set('topic', next);
    else all.delete('topic');
    setParams(all, { replace: true });
  };
  return {
    query,
    /** @param {string} language */
    shown(language) {
      if (own) return { ...own, title: own.proposition };
      if (query.data) return fromCatalogue(query.data, language);
      return id === null && turn === 0 ? draft?.topic : null;
    },
    /** What the server needs, or nothing when the topic of a saved setup stays. */
    body: own ? { check_token: own.check_token } : query.data ? { topic_id: query.data.id } : null,
    unchanged: draft !== null && id === null && !own && turn === 0,
    another() {
      setOwn(null);
      setAsked(difficulty);
      setTurn(turn + 1);
      setId(null);
    },
    pick(topic) {
      queries.setQueryData(['topic', topic.id], topic);
      setOwn(null);
      setId(topic.id);
    },
    setOwn,
  };
}

function Section({ title, children }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 text-14 text-muted">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Setup({ setup, draft, params, setParams }) {
  const { modes: setups } = setup;
  const navigate = useNavigate();
  const toast = useToast();
  const save = useSaveSetup();
  const quota = useRead(['quota'], '/users/me/quota');
  const all = useChoices(
    draft
      ? { [draft.mode]: draft }
      : Object.fromEntries(Object.entries(setups).map(([name, { defaults }]) => [name, defaults])),
  );
  const [failure, setFailure] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState('');
  // The address follows this choice a moment later, and the switch must not wait for it.
  const [mode, setMode] = useState(() => {
    const wanted = params.get('mode');
    return draft?.mode ?? (Object.hasOwn(setups, wanted ?? '') ? wanted : 'solo');
  });
  const choices = all.of(mode);
  const change = (changes) => all.change(mode, changes);
  const topic = useTopic({ params, setParams, difficulty: choices.difficulty, draft });
  const shown = topic.shown(choices.language);
  const careful = shown?.sensitivity === 'careful';
  const { available, reason } = setups[mode];
  const wantsVoice = mode === 'duo' ? choices.config.voice !== null : choices.config.agent_voice;
  const left = quota.data?.[mode].left;
  const { explore, ...sides } = copy.positions;
  const spoken = choices.input_mode === 'voice';

  const send = async (start) => {
    setBusy(start ? 'start' : 'save');
    setFailure(null);
    const { config } = choices;
    try {
      const id = await save({
        draft,
        start,
        body: {
          mode,
          ...(topic.unchanged ? {} : { topic: topic.body }),
          user_position: choices.user_position,
          difficulty: choices.difficulty,
          language: choices.language,
          input_mode: choices.input_mode,
          keep_audio: spoken && choices.keep_audio,
          config: mode === 'duo' ? { ...config, personality: personalityFor(config.personality, careful) } : config,
        },
      });
      if (!start) toast({ tone: 'good', title: copy.saved });
      navigate(`/app/debate/${id}`);
    } catch (error) {
      setFailure(error);
      setBusy('');
    }
  };
  const open = failure?.code === 'ACTIVE_DEBATE_EXISTS' && failure.details[0]?.issue;
  const ready = topic.unchanged || topic.body !== null;

  return (
    <div className="grid gap-x-8 gap-y-8 md:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="flex min-w-0 flex-col gap-8">
        {!draft && (
          <div>
            <SegmentedControl
              label={copy.mode}
              hideLabel
              options={options(modes)}
              value={mode}
              onChange={(value) => {
                setMode(value);
                const next = new URLSearchParams(params);
                next.set('mode', value);
                setParams(next, { replace: true });
              }}
            />
            <p key={mode} className="enter-fade mt-2 text-14 text-muted">
              {home.modeTexts[mode]}
            </p>
          </div>
        )}
        <Section title={copy.topic}>
          <TopicSection
            query={topic.query}
            topic={shown}
            language={choices.language}
            onAnother={topic.another}
            onPick={topic.pick}
            onOwn={topic.setOwn}
            hasOwn={setup.custom_topics}
          />
        </Section>
        <div>
          <SegmentedControl
            label={copy.position}
            options={options(mode === 'duo' ? sides : { ...sides, explore })}
            value={choices.user_position}
            onChange={(position) => change({ user_position: position })}
          />
          <p key={choices.user_position} className="enter-fade mt-2 text-14 text-muted">
            {copy.positionHelp[choices.user_position]}
          </p>
        </div>
        <SetupFields mode={mode} choices={choices} careful={careful} onChange={change} />
      </div>

      <aside aria-label={copy.summary} className="md:sticky md:top-6 md:self-start">
        <Surface className="flex flex-col items-stretch gap-5 p-6">
          <SideLight side={choices.user_position} />
          <div>
            <h2 className="display text-20">{copy.summary}</h2>
            <p className="mt-3 flex flex-wrap items-center gap-3 text-14 text-muted">
              <SideBadge side={choices.user_position} label={copy.positions[choices.user_position]} />
              {modes[mode]}
            </p>
            <p className="mt-2 text-14 text-muted">{choicesOf({ mode, ...choices })}</p>
          </div>
          {spoken ? (
            <Switch
              label={copy.keepAudio}
              description={choices.keep_audio ? copy.keepAudioOn : copy.keepAudioOff}
              checked={choices.keep_audio}
              onChange={(value) => change({ keep_audio: value })}
            />
          ) : (
            <p className="text-14 text-muted">{copy.textOnly}</p>
          )}
          {available ? (
            quota.data && (
              <p className="text-14 text-muted">{quotaText(quota.data[mode], mode, quota.data.resets_at)}</p>
            )
          ) : (
            <p className="text-14">{fill(copy.closed[reason], { mode: modes[mode] })}</p>
          )}
          {available && !setup.voices && wantsVoice && <p className="text-14 text-muted">{copy.noVoices}</p>}
          <FormError>
            {failure && (
              <>
                {errorText(failure)}{' '}
                {open && (
                  <Link to={`/app/debate/${open}`} className="link inline-flex min-h-touch items-center">
                    {home.resume.action}
                  </Link>
                )}
              </>
            )}
          </FormError>
          <div className="flex flex-col gap-3">
            {available && (
              <Button
                disabled={!ready || left === 0}
                loading={busy === 'start'}
                loadingLabel={copy.starting}
                onClick={() => send(true)}
              >
                {copy.start}
              </Button>
            )}
            <Button
              variant={available ? 'secondary' : 'primary'}
              disabled={!ready}
              loading={busy === 'save'}
              loadingLabel={copy.saving}
              onClick={() => send(false)}
            >
              {copy.save}
            </Button>
          </div>
        </Surface>
      </aside>
    </div>
  );
}

/** What this debate builds on: the one thing to work on from last time (PRD 23.1), or the side argued before. */
function LastTime({ draft }) {
  const query = useRead(['debates', draft.id, 'focus'], `/debates/${draft.id}/focus`, {
    enabled: draft.attempt_number > 1,
  });
  const focus = query.data?.focus;
  const earlier = focus?.debate_id ?? draft.switched_from;
  if (!earlier) return null;
  return (
    <section aria-label={copy.focus.title} className="enter-fade mb-8 max-w-measure border-l-2 border-text pl-4">
      <h2 className="text-14 text-muted">{copy.focus.title}</h2>
      {focus ? (
        <>
          <p className="display mt-1 text-20">{focus.criterion_name}</p>
          <p className="mt-1 text-16">{focus.instruction}</p>
        </>
      ) : (
        <p className="mt-1 text-16">{fill(copy.focus.switched, { minutes: draft.config.length_minutes })}</p>
      )}
      <Link to={`/app/debate/${earlier}/report`} className="link inline-flex min-h-touch items-center text-14">
        {copy.focus.earlier}
      </Link>
    </section>
  );
}

const waiting = (
  <div className="grid gap-x-8 gap-y-8 md:grid-cols-[minmax(0,1fr)_21rem]">
    <div className="flex flex-col gap-8">
      <Skeleton className="h-12 w-full max-w-narrow" />
      <Skeleton className="h-figure w-full" />
      <Skeleton className="h-12 w-full max-w-narrow" />
    </div>
    <Skeleton className="h-figure w-full" />
  </div>
);

/** One setup for all three modes, new or saved before (PRD 13). */
export default function SetupPage() {
  const [params, setParams] = useSearchParams();
  const draftId = params.get('draft');
  const setup = useRead(['setup'], '/debates/setup');
  const saved = useRead(['debates', draftId], `/debates/${encodeURIComponent(draftId ?? '')}`, {
    enabled: draftId !== null,
  });
  if (saved.data && saved.data.status !== 'draft') return <Navigate to={`/app/debate/${draftId}`} replace />;
  return (
    <div className="page-x py-8">
      <h1 className="display text-title">{draftId ? copy.editTitle : copy.title}</h1>
      <div className="mt-6 md:mt-8">
        <Loaded query={setup} skeleton={waiting}>
          {(now) =>
            draftId ? (
              <Loaded query={saved} skeleton={waiting}>
                {(draft) => (
                  <>
                    <LastTime draft={draft} />
                    <Setup key={draft.id} setup={now} draft={draft} params={params} setParams={setParams} />
                  </>
                )}
              </Loaded>
            ) : (
              <Setup setup={now} draft={null} params={params} setParams={setParams} />
            )
          }
        </Loaded>
      </div>
    </div>
  );
}
