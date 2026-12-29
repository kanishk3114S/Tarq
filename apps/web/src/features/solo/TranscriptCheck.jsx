import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSession } from '../../app/session-context.js';
import { useRead } from '../../app/useRead.js';
import { PlayIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge } from '../../components/ui/display.jsx';
import { cx } from '../../lib/cx.js';
import { errorText } from '../../lib/errors.js';
import { clock, fill } from '../../lib/format.js';
import { changeRatio, wordsOf } from '../../lib/words.js';
import messages from '../../messages/room.en.json';
import { FormError } from '../account/fields.jsx';
import { Loaded } from '../settings/parts.jsx';

const { check: copy } = messages.solo;
const UNSURE = 0.6;
const ENOUGH = 40;

/** Plays the recording from any line, as long as the sound still exists. */
function usePlayFrom(recordingId) {
  const { session } = useSession();
  const audio = useRef(/** @type {HTMLAudioElement | null} */ (null));
  const [playing, setPlaying] = useState(/** @type {number | null} */ (null));
  if (!recordingId) return { element: null, play: null, playing };
  const play = async (startMs, endMs) => {
    const element = audio.current;
    if (!element) return;
    if (!element.src) element.src = (await session.request(`/recordings/${recordingId}/access`)).data.url;
    element.currentTime = startMs / 1000;
    element.ontimeupdate = () => element.currentTime * 1000 >= endMs && element.pause();
    setPlaying(startMs);
    await element.play().catch(() => setPlaying(null));
  };
  const element = (
    // eslint-disable-next-line jsx-a11y/media-has-caption -- the words stand right beside it
    <audio ref={audio} preload="none" onPause={() => setPlaying(null)} onError={() => setPlaying(null)} />
  );
  return { element, play, playing };
}

function Lines({ debate, view, take, work, onAgain, canRecord }) {
  const { session } = useSession();
  const queries = useQueryClient();
  const [lines, setLines] = useState(() =>
    (view.corrected_segments ?? view.original_segments).map(({ id, text }) => ({ id, text })),
  );
  const [compare, setCompare] = useState(false);
  const [sending, setSending] = useState(false);
  const { element, play, playing } = usePlayFrom(view.recording_id);
  const text = lines
    .map((line) => line.text.trim())
    .filter(Boolean)
    .join(' ');
  const ratio = changeRatio(view.original_text, text);
  const rewrite = ratio > view.change_limit;
  const heard = new Map(view.original_segments.map((segment) => [segment.id, segment]));
  const path = `/debates/${debate.id}/transcript`;

  /** The words first, then the report. Both can be repeated without harm. */
  const send = async () => {
    if (sending) return;
    setSending(true);
    try {
      const changed = lines.filter((line) => line.text !== heard.get(line.id)?.text);
      const body = changed.length ? { segments: lines } : { reset: true };
      if (changed.length || view.corrected_text !== null) {
        const { data } = await session.request(path, { method: 'PATCH', body });
        queries.setQueryData(['debates', debate.id, 'transcript'], data);
      }
      await work.post('evaluate', `/debates/${debate.id}/evaluation`, { body: { transcript_checked: true } });
    } catch (error) {
      work.fail(error);
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="enter-page flex w-full max-w-measure flex-col gap-5 self-start sm:mx-auto">
      {element}
      <div>
        <h2 className="display text-title">{copy.title}</h2>
        <p className="mt-2 text-16 text-muted">{play ? copy.text : copy.textSilent}</p>
        {view.needs_check && <p className="mt-2 text-16 text-warn">{copy.unsure}</p>}
      </div>
      <div className="panel rim p-2 sm:p-4">
        <ol lang={debate.language}>
          {lines.map((line, index) => {
            const segment = heard.get(line.id);
            const unsure = segment.confidence !== null && segment.confidence < UNSURE;
            return (
              <li key={line.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-1 py-1">
                {play ? (
                  <button
                    type="button"
                    lang="en"
                    aria-label={fill(copy.line, { time: clock(segment.start_ms / 1000) })}
                    onClick={() => void play(segment.start_ms, segment.end_ms)}
                    className={cx(
                      'motion-press tabular inline-flex min-h-touch items-center gap-1 rounded-control px-2 text-12 hover:bg-raised',
                      playing === segment.start_ms ? 'text-text' : 'text-muted',
                    )}
                  >
                    <PlayIcon className="size-3" />
                    {clock(segment.start_ms / 1000)}
                  </button>
                ) : (
                  <span className="tabular flex min-h-touch items-center px-2 text-12 text-muted">
                    {clock(segment.start_ms / 1000)}
                  </span>
                )}
                <div>
                  <textarea
                    rows={1}
                    value={line.text}
                    aria-label={fill(copy.line, { time: clock(segment.start_ms / 1000) })}
                    aria-invalid={undefined}
                    onChange={(event) =>
                      setLines(lines.map((old, at) => (at === index ? { ...old, text: event.target.value } : old)))
                    }
                    className={cx(
                      'fit motion-press min-h-touch w-full resize-none rounded-control border bg-transparent px-3 py-2 text-16 hover:bg-well focus:bg-well',
                      unsure ? 'border-dashed border-warn' : 'border-transparent hover:border-hairline',
                    )}
                  />
                  {unsure && (
                    <p lang="en" className="px-3 text-12 text-warn">
                      {copy.unsureLine}
                    </p>
                  )}
                  {compare && line.text !== segment.text && (
                    <p className="px-3 pb-2 text-14 text-muted">
                      <span lang="en">{copy.original}: </span>
                      {segment.text}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span role="status">
          <Badge tone={rewrite ? 'warn' : 'neutral'}>
            <span className="tabular py-1">{fill(copy.changed, { percent: Math.round(ratio * 100) })}</span>
          </Badge>
        </span>
        {ratio > 0 && (
          <>
            <Button variant="ghost" aria-pressed={compare} onClick={() => setCompare(!compare)}>
              {copy.showOriginal}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setLines(view.original_segments.map(({ id, text: original }) => ({ id, text: original })))}
            >
              {copy.reset}
            </Button>
          </>
        )}
      </div>
      {rewrite && (
        <p role="status" className="text-16 text-warn">
          {copy.rewrite}
        </p>
      )}
      {wordsOf(text).length < ENOUGH && <p className="text-16 text-warn">{copy.short}</p>}
      <FormError>{work.error && errorText(work.error)}</FormError>
      <div className="flex flex-wrap gap-3 pb-4">
        <Button loading={sending || work.busy === 'evaluate'} loadingLabel={copy.sending} onClick={() => void send()}>
          {copy.send}
        </Button>
        {canRecord && (
          <Button variant="secondary" disabled={sending || take.sending.busy} onClick={onAgain}>
            {copy.again}
          </Button>
        )}
      </div>
    </div>
  );
}

/** What was heard, to be corrected before it is judged (SOLO-05, SOLO-06). */
export function TranscriptCheck(props) {
  const query = useRead(['debates', props.debate.id, 'transcript'], `/debates/${props.debate.id}/transcript`, {
    staleTime: 0,
  });
  return <Loaded query={query}>{(view) => <Lines key={view.turn_id} {...props} view={view} />}</Loaded>;
}
