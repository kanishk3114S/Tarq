import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router';
import { ActionLink } from '../../app/AppShell.jsx';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { TranscriptSegment } from '../../components/debate/talk.jsx';
import { TrashIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { EmptyState } from '../../components/ui/display.jsx';
import { ConfirmDestructive } from '../../components/ui/overlays.jsx';
import { useToast } from '../../components/ui/Toast.jsx';
import { cx } from '../../lib/cx.js';
import { errorText } from '../../lib/errors.js';
import { clock, fill, longDate } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';
import { Loaded } from '../settings/parts.jsx';
import { speakerName } from '../room/speakers.js';
import { Number, nameOf } from './Notes.jsx';
import { Player } from './Player.jsx';
import { nameFor, save, textOf } from './files.js';
import { linesOf, notesOf } from './lines.js';
import { useReport } from './useReport.js';
import { tracksOf, useSound } from './useSound.jsx';

const { replay: copy } = messages;
const NONE = [];

/** What was said, turn by turn, with its notes. The line being played is lit and says so. */
function Lines({ data, lines, notes, at, now, onPlay }) {
  const { debate } = data;
  const marked = useRef(/** @type {HTMLLIElement | null} */ (null));
  useEffect(() => {
    marked.current?.scrollIntoView({ block: 'center' });
    marked.current?.focus({ preventScroll: true });
  }, [at]);
  return (
    <ol aria-label={copy.timeline} className="flex flex-col">
      {lines.map((line, index) => {
        const own = notes.filter(({ line: of }) => of?.key === line.key);
        const starts = debate.mode !== 'solo' && lines[index - 1]?.turn_id !== line.turn_id;
        return (
          <li
            key={line.key}
            ref={line.key === at ? marked : undefined}
            tabIndex={line.key === at ? -1 : undefined}
            aria-current={line.key === now || undefined}
            className="rounded-control outline-none"
          >
            {starts && (
              <p className="mt-6 flex items-baseline gap-3 px-3 text-14">
                <span className={cx('font-medium', line.participant !== 'user' && 'text-muted')}>
                  {speakerName(line.participant)}
                </span>
                <time className="tabular text-12 text-muted">{clock(line.seconds)}</time>
              </p>
            )}
            <TranscriptSegment
              lang={debate.language}
              seconds={debate.mode === 'solo' ? line.seconds : null}
              text={line.text}
              active={line.key === now || (now === null && line.key === at)}
              onJump={onPlay ? () => onPlay(line) : undefined}
              jumpLabel={messages.player.play}
              marks={own.map(({ kind, number }) => ({
                kind,
                number,
                href: `#mark-${number}`,
                label: `${nameOf(notes[number - 1], notes)}`,
              }))}
            />
            {line.key === now && <span className="sr-only">{copy.now}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Files({ data, lines, tracks }) {
  const { session } = useSession();
  const queries = useQueryClient();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [asking, setAsking] = useState(false);
  const { debate } = data;
  const run = async (name, work) => {
    if (busy) return;
    setBusy(name);
    try {
      await work();
    } catch (error) {
      toast({ tone: 'bad', title: errorText(error) });
    } finally {
      setBusy('');
    }
  };
  const sound = () =>
    run('audio', async () => {
      for (const [index, track] of tracks.entries()) {
        const { data: access } = await session.request(`/recordings/${track.id}/access`);
        const response = await fetch(access.url);
        if (!response.ok) throw new Error('The recording could not be loaded.');
        const ending = `${tracks.length > 1 ? `${index + 1}.` : ''}${track.mime_type.split('/')[1].split(';')[0]}`;
        save(await response.blob(), nameFor(debate, ending));
      }
    });
  const remove = () =>
    run('remove', async () => {
      for (const { id } of tracks) await session.request(`/recordings/${id}`, { method: 'DELETE' });
      setAsking(false);
      await queries.invalidateQueries({ queryKey: ['debates', debate.id] });
      toast({ tone: 'good', title: copy.removed });
    });
  const until = tracks[0]?.delete_after;
  return (
    <section aria-label={copy.download} className="border-t border-hairline pt-6">
      <h2 className="display text-20">{copy.download}</h2>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button
          variant="secondary"
          onClick={() =>
            save(new Blob(['\uFEFF', textOf(data, lines)], { type: 'text/plain' }), nameFor(debate, 'txt'))
          }
        >
          {copy.text}
        </Button>
        {tracks.length > 0 && (
          <Button
            variant="secondary"
            loading={busy === 'audio'}
            loadingLabel={copy.saving}
            onClick={() => void sound()}
          >
            {copy.audio}
          </Button>
        )}
      </div>
      {tracks.length > 0 && (
        <>
          <p className="mt-4 text-14 text-muted">
            {until ? fill(copy.until, { date: longDate(until) }) : copy.forever}
          </p>
          <Button variant="ghost" className="-ml-5 mt-2" onClick={() => setAsking(true)}>
            <TrashIcon className="size-4" />
            {copy.remove}
          </Button>
          <ConfirmDestructive
            open={asking}
            onOpenChange={setAsking}
            title={copy.removeTitle}
            description={copy.removeText}
            confirmLabel={copy.remove}
            cancelLabel={app.common.cancel}
            loading={busy === 'remove'}
            loadingLabel={copy.removing}
            onConfirm={(event) => {
              event.preventDefault();
              void remove();
            }}
          />
        </>
      )}
    </section>
  );
}

function Replay({ data, recordings }) {
  const [params] = useSearchParams();
  const { debate, evaluation } = data;
  const lines = useMemo(() => linesOf(data), [data]);
  // A place in the original words may have no line of its own after a correction. Then it is the start of that turn.
  const wanted = params.get('at');
  const at = (lines.find(({ key }) => key === wanted) ?? lines.find(({ turn_id: turn }) => wanted?.startsWith(turn)))
    ?.key;
  const notes = useMemo(() => notesOf(evaluation, lines), [evaluation, lines]);
  const tracks = useMemo(() => tracksOf(recordings), [recordings]);
  const sound = useSound(tracks);
  const track = tracks[sound.track];
  const timed = debate.mode === 'solo' && lines.some(({ end }) => end !== null);
  const own = lines.filter((line) => line.turn_id === track?.turn_id);
  const started = sound.playing || sound.time > 0;
  const now = !started
    ? null
    : ((timed ? own.findLast(({ seconds }) => sound.time >= seconds - 0.05) : own[0])?.key ?? null);
  const play = (line) => {
    const index = tracks.findIndex(({ turn_id: turn }) => turn === line.turn_id);
    if (index >= 0) void sound.playFrom(index, timed ? line.seconds : 0);
  };
  return (
    <div className="mt-6 grid items-start gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <div className="flex min-w-0 flex-col gap-6">
        {tracks.length > 0 ? (
          <Player
            sound={sound}
            notes={
              timed ? notes.filter(({ line }) => line).map((note) => ({ ...note, seconds: note.line.seconds })) : NONE
            }
          />
        ) : (
          <p className="text-16 text-muted">{copy.noAudio}</p>
        )}
        <Lines
          data={data}
          lines={lines}
          notes={notes}
          at={at}
          now={now}
          onPlay={tracks.length > 0 && timed ? play : undefined}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-8">
        {notes.length > 0 && (
          <ul className="flex flex-col">
            {notes.map((note) => (
              <li key={note.number} id={`mark-${note.number}`} className="scroll-mt-24">
                <Link
                  replace
                  to={`?at=${encodeURIComponent(note.line?.key ?? '')}`}
                  onClick={() => tracks.length > 0 && timed && note.line && play(note.line)}
                  className="motion-press flex min-h-touch items-center gap-3 rounded-control px-2 py-2 text-16 hover:bg-raised"
                >
                  <Number note={note} />
                  <span className="min-w-0 grow">{nameOf(note, notes)}</span>
                  {note.line?.seconds != null && (
                    <span className="tabular text-12 text-muted">{clock(note.line.seconds)}</span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Files data={data} lines={lines} tracks={tracks} />
      </div>
    </div>
  );
}

/** The whole debate again, with or without sound (REPLAY-01 to REPLAY-03). */
export default function ReplayPage() {
  const { id = '' } = useParams();
  const { query, debate } = useReport(id);
  const recordings = useRead(['debates', id, 'recordings'], `/debates/${encodeURIComponent(id)}/recordings`);
  if (debate.data && !debate.data.ended_at) return <Navigate to={`/app/debate/${id}`} replace />;
  if (debate.error?.code === 'NOT_FOUND')
    return (
      <div className="page-x py-8">
        <EmptyState
          as="h1"
          title={messages.frame.gone}
          text={messages.frame.goneText}
          action={<ActionLink to="/app/history">{messages.report.back}</ActionLink>}
        />
      </div>
    );
  return (
    <div className="page-x pb-16 pt-4">
      <Link to={`/app/debate/${id}`} className="link inline-flex min-h-touch items-center text-14">
        {copy.back}
      </Link>
      <h1 className="mt-2 text-14 text-muted">{copy.title}</h1>
      <Loaded query={query}>
        {(data) => (
          <>
            <p lang={data.debate.language} className="display mt-1 max-w-measure text-title">
              {data.debate.topic.title}
            </p>
            <Loaded query={recordings}>{({ recordings: kept }) => <Replay data={data} recordings={kept} />}</Loaded>
          </>
        )}
      </Loaded>
    </div>
  );
}
