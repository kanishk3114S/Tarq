import { useEffect, useState } from 'react';
import { AudioPlayer } from '../../components/debate/voice.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { ErrorState, Loading, Skeleton } from '../../components/ui/display.jsx';
import { ConfirmDestructive } from '../../components/ui/overlays.jsx';
import { cx } from '../../lib/cx.js';
import { errorText } from '../../lib/errors.js';
import { clock, fill } from '../../lib/format.js';
import { fileOf } from '../../lib/upload.js';
import app from '../../messages/app.en.json';
import { common } from '../../messages/en.json';
import messages from '../../messages/room.en.json';
import { LiveWave } from '../room/LiveWave.jsx';

const { solo, mic, device, player } = messages;

/** One number of the clock with its name. */
const Time = ({ label, seconds, loud = false, tone }) => (
  <div className="flex flex-col items-center">
    <span className={cx('tabular', loud ? 'text-hero' : 'text-28 text-muted', tone)}>{clock(seconds)}</span>
    <span className="text-14 text-muted">{label}</span>
  </div>
);

/** Speaking: how long, how much is left, how loud, and whether it is recording, in words (SOLO-01, SOLO-02). */
export function Recording({ take, side, seconds, offline, grace: allowed = 10 }) {
  const spoken = take.elapsed_ms / 1000;
  const left = seconds - spoken;
  const live = take.phase === 'recording';
  const grace = Math.ceil(allowed + left);
  return (
    <div className="enter-page flex w-full max-w-measure flex-col items-center gap-6 text-center">
      <p role="status" className={cx('display text-24', live ? 'text-text' : 'text-muted')}>
        {live ? solo.record.speaking : take.phase === 'paused' ? solo.record.paused : solo.record.ready}
      </p>
      <LiveWave level={take.level} live={live} side={side} />
      <div className="flex items-end gap-10">
        <Time loud label={solo.record.elapsed} seconds={spoken} />
        <Time
          label={solo.record.remaining}
          seconds={Math.max(0, Math.ceil(left))}
          tone={left <= 10 ? 'text-warn' : undefined}
        />
      </div>
      <div className="flex min-h-12 flex-col items-center gap-2 text-16">
        {left <= 0 && live && (
          <p role="alert" className="font-medium text-warn">
            {fill(solo.record.grace, { count: Math.max(0, grace) })}
          </p>
        )}
        {take.phase === 'paused' && <p className="text-muted">{solo.record.pausedText}</p>}
        {take.silent && (
          <p role="alert" className="text-warn">
            {mic.silent}
          </p>
        )}
        {offline && <p className="text-warn">{device.offline}</p>}
        {take.problem === 'full' && <p className="text-warn">{device.full.text}</p>}
      </div>
    </div>
  );
}

/** Listen, go again, or go on (PRD 14.1). Only the last take is kept. */
export function Preview({ take, limit, onSend, onAgain }) {
  const [url, setUrl] = useState('');
  const [asking, setAsking] = useState(false);
  const { store, take: mine } = take;
  const left = limit - mine.number;
  useEffect(() => {
    let made = '';
    let over = false;
    void store
      .change(mine.id, {})
      .then((newest) => fileOf(store, newest ?? mine))
      .then(({ blob }) => {
        if (over) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      });
    return () => {
      over = true;
      URL.revokeObjectURL(made);
    };
  }, [store, mine]);
  return (
    <div className="panel rim enter-page flex w-full max-w-measure flex-col gap-5 p-5 sm:p-7">
      <div>
        <h2 className="display text-24">{solo.preview.title}</h2>
        <p className="mt-1 text-14 text-muted">
          {fill(solo.preview.text, { number: mine.number, limit })} {left < 1 && solo.preview.noMore}
        </p>
      </div>
      {url ? (
        <AudioPlayer src={url} title={solo.preview.title2} messages={player} length={take.elapsed_ms / 1000} />
      ) : (
        <Loading label={app.common.loading}>
          <Skeleton className="h-touch w-full" />
        </Loading>
      )}
      <div className="flex flex-wrap gap-3">
        <Button onClick={onSend}>{solo.preview.send}</Button>
        {left > 0 && (
          <Button variant="secondary" onClick={() => setAsking(true)}>
            {solo.preview.again}
          </Button>
        )}
      </div>
      <ConfirmDestructive
        open={asking}
        onOpenChange={setAsking}
        title={solo.preview.againTitle}
        description={left === 1 ? solo.preview.againTextOne : fill(solo.preview.againText, { count: left })}
        confirmLabel={solo.preview.again}
        cancelLabel={app.common.cancel}
        onConfirm={() => {
          setAsking(false);
          onAgain();
        }}
      />
    </div>
  );
}

/** How much has really arrived (UPLOAD-02), and what to do when it did not. */
export function Sending({ sending, onCancel, onRetry }) {
  if (sending.error)
    return (
      <div className="w-full max-w-measure">
        <ErrorState
          title={solo.upload.failed}
          text={`${errorText(sending.error)} ${solo.upload.failedText}`}
          onRetry={onRetry}
          retryLabel={solo.upload.retry}
          requestId={sending.error.requestId}
          requestIdLabel={common.requestId}
        />
      </div>
    );
  const percent = Math.round(sending.part * 100);
  return (
    <div className="enter-page flex w-full max-w-narrow flex-col items-start gap-4">
      <h2 className="display text-24">{solo.upload.title}</h2>
      <p role="status" className={cx('text-16', sending.offline ? 'text-warn' : 'text-muted')}>
        {sending.offline ? device.offline : solo.upload.text}
      </p>
      <div
        role="progressbar"
        aria-label={solo.upload.progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2 w-full overflow-hidden rounded-full bg-hairline"
      >
        <span className="bar block h-full rounded-full bg-text" style={{ '--part': sending.part }} />
      </div>
      <div className="flex w-full items-center justify-between">
        <span className="tabular text-14 text-muted">{percent}%</span>
        <Button variant="ghost" className="-mr-5" onClick={onCancel}>
          {solo.upload.cancel}
        </Button>
      </div>
    </div>
  );
}
