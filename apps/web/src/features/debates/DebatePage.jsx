import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useRead } from '../../app/useRead.js';
import { TrashIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, EmptyState, SideBadge } from '../../components/ui/display.jsx';
import { SideLight, Surface } from '../../components/ui/InteractiveSurface.jsx';
import { ConfirmDestructive } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { errorText } from '../../lib/errors.js';
import { dayAndTime, fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';
import { FormError } from '../account/fields.jsx';
import { Loaded } from '../settings/parts.jsx';
import { useDebateActions, useDeleteDebate } from './useDebateActions.js';
import { lengthOf, quotaText, resultOf } from './words.js';

const { debate: copy, common, debates, modes, onboarding, sides, home, errors } = messages;
const DAY_MS = 24 * 60 * 60 * 1000;
const RUNNING = ['active', 'paused'];
const TONES = { active: 'good', paused: 'warn', evaluation_failed: 'bad' };
const OVER = ['completed', 'evaluation_failed', 'cancelled', 'abandoned', 'expired'];

function Facts({ debate }) {
  const facts = [
    [copy.mode, modes[debate.mode]],
    [copy.length, lengthOf(debate)],
    [copy.difficulty, onboarding.difficulties[debate.difficulty]],
    [copy.language, onboarding.languages[debate.language]],
    [copy.input, debates.inputs[debate.input_mode]],
    ...(debate.input_mode === 'voice' ? [[copy.recording, debate.keep_audio ? copy.kept : copy.notKept]] : []),
    [copy.created, dayAndTime(debate.created_at)],
    ...(debate.attempt_number > 1 ? [[copy.attempt, debate.attempt_number]] : []),
  ];
  return (
    <dl className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      {facts.map(([label, value]) => (
        <div key={label}>
          <dt className="text-14 text-muted">{label}</dt>
          <dd className="text-16">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** What was said, for debates that got that far. */
function Transcript({ debate }) {
  const query = useRead(['debates', debate.id, 'turns'], `/debates/${debate.id}/turns`);
  return (
    <section>
      <h2 className="display text-20">{copy.transcript}</h2>
      <div className="mt-4">
        <Loaded query={query}>
          {({ turns }) =>
            turns.length ? (
              <dl className="flex flex-col gap-5">
                {turns.map((turn) => (
                  <div key={turn.id}>
                    <dt className="text-14 text-muted">{copy.turns[turn.participant]}</dt>
                    <dd lang={debate.language} className="mt-1 max-w-measure text-16">
                      {turn.content}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="text-16 text-muted">{copy.noTurns}</p>
            )
          }
        </Loaded>
      </div>
    </section>
  );
}

/** Something that cannot be taken back is asked twice. */
const CONFIRM = {
  end: { title: copy.endTitle, description: copy.endText, confirmLabel: copy.end },
  cancel: { title: copy.discardTitle, description: copy.discardText, confirmLabel: copy.discard },
  delete: { title: copy.deleteTitle, description: copy.deleteText, confirmLabel: copy.delete },
};

function Debate({ debate }) {
  const navigate = useNavigate();
  const toast = useToast();
  const remove = useDeleteDebate();
  const { busy, failure, act, repeat } = useDebateActions(debate);
  const [asking, setAsking] = useState(/** @type {'end' | 'cancel' | 'delete' | null} */ (null));
  const [deleting, setDeleting] = useState(false);
  const quota = useRead(['quota'], '/users/me/quota', { enabled: debate.status === 'draft' && debate.available });
  const { score, text } = resultOf(debate);
  const mode = modes[debate.mode];
  const draft = debate.status === 'draft';
  const running = RUNNING.includes(debate.status);
  const over = OVER.includes(debate.status);
  const until = dayAndTime(new Date(new Date(debate.last_activity_at).getTime() + DAY_MS));
  const open = failure?.code === 'ACTIVE_DEBATE_EXISTS' && failure.details[0]?.issue;

  const confirm = async () => {
    if (asking === 'delete') {
      setDeleting(true);
      try {
        await remove(debate.id);
        navigate('/app/history', { replace: true });
      } catch (error) {
        setAsking(null);
        setDeleting(false);
        toast({ tone: 'bad', title: errorText(error) });
      }
      return;
    }
    await act(asking);
    setAsking(null);
  };
  const again = async (other) => {
    const made = await repeat(other);
    if (made) navigate(`/app/debate/${made.id}`);
  };
  const action = (name, label, loadingLabel, onClick, variant) => (
    <Button variant={variant} loading={busy === name} loadingLabel={loadingLabel} onClick={onClick}>
      {label}
    </Button>
  );

  return (
    <article>
      <h1 lang={debate.language} className="display max-w-measure text-title">
        {debate.topic.title}
      </h1>
      <p className="mt-4 flex flex-wrap items-center gap-3 text-14 text-muted">
        <SideBadge side={debate.user_position} label={sides[debate.user_position]} />
        <span key={debate.status} className="enter-pop inline-flex">
          <Badge tone={TONES[debate.status]}>{debates.status[debate.status]}</Badge>
        </span>
      </p>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <Surface key={debate.status} className="enter-page flex flex-col items-start gap-5 p-6 sm:p-8">
          <SideLight side={debate.user_position} />
          {draft && (
            <>
              <p className="max-w-measure text-16">
                {fill(debate.available ? copy.draft : copy.draftSoon, { mode, time: until })}
              </p>
              {quota.data && (
                <p className="text-14 text-muted">
                  {quotaText(quota.data[debate.mode], debate.mode, quota.data.resets_at)}
                </p>
              )}
            </>
          )}
          {running && <p className="max-w-measure text-16">{copy.room}</p>}
          {!draft && !running && (
            <p className="flex items-baseline gap-3 text-16">
              {score !== null && <span className="display tabular text-title">{score}</span>}
              {text}
            </p>
          )}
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
          <div className="flex flex-wrap gap-3">
            {draft && debate.available && action('start', copy.start, copy.starting, () => act('start'))}
            {draft && (
              <ActionLink
                to={`/app/debate/new?draft=${debate.id}`}
                variant={debate.available ? 'secondary' : 'primary'}
              >
                {copy.edit}
              </ActionLink>
            )}
            {debate.status === 'active' && action('pause', copy.pause, copy.working, () => act('pause'), 'secondary')}
            {debate.status === 'paused' && action('resume', copy.resume, copy.working, () => act('resume'))}
            {running && action('end', copy.end, copy.ending, () => setAsking('end'), 'secondary')}
            {(draft || running) && action('cancel', copy.discard, copy.working, () => setAsking('cancel'), 'ghost')}
            {over && action('again', copy.again, copy.working, () => again(false))}
            {over &&
              debate.user_position !== 'explore' &&
              action('other', copy.otherSide, copy.working, () => again(true), 'secondary')}
          </div>
        </Surface>
        <Surface className="p-6">
          <Facts debate={debate} />
        </Surface>
      </div>

      <div className="mt-10 flex max-w-measure flex-col gap-10">
        {debate.started_at && <Transcript debate={debate} />}
        {over && (
          <div>
            <Button variant="ghost" className="-ml-5" onClick={() => setAsking('delete')}>
              <TrashIcon className="size-4" />
              {copy.delete}
            </Button>
          </div>
        )}
      </div>
      {asking && (
        <ConfirmDestructive
          open
          onOpenChange={() => setAsking(null)}
          {...CONFIRM[asking]}
          cancelLabel={common.cancel}
          loading={deleting || busy === asking}
          loadingLabel={asking === 'delete' ? copy.deleting : copy.working}
          onConfirm={(event) => {
            event.preventDefault();
            void confirm();
          }}
        />
      )}
    </article>
  );
}

/** One debate: a setup that waits, one that runs, or one that is over. */
export default function DebatePage() {
  const { id = '' } = useParams();
  const query = useRead(['debates', id], `/debates/${encodeURIComponent(id)}`);
  return (
    <div className="page-x pb-12 pt-4">
      <Link to="/app/history" className="link inline-flex min-h-touch items-center text-14">
        {copy.back}
      </Link>
      <div className="mt-2">
        {query.error?.code === 'NOT_FOUND' ? (
          <EmptyState
            as="h1"
            title={errors.NOT_FOUND}
            text={copy.gone}
            action={<ActionLink to="/app/history">{copy.back}</ActionLink>}
          />
        ) : (
          <Loaded query={query}>{(debate) => <Debate key={debate.id} debate={debate} />}</Loaded>
        )}
      </div>
    </div>
  );
}
