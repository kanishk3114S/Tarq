import { ParticipantCard } from '../../components/debate/talk.jsx';
import { AlertIcon, PlayIcon, SpinnerIcon, StopIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { SegmentedControl, Switch } from '../../components/ui/choices.jsx';
import { cx } from '../../lib/cx.js';
import { clock, fill } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';
import { useSlow } from '../room/Heard.jsx';
import { LiveWave } from '../room/LiveWave.jsx';

const { duo, mic, solo } = messages;
const SLOW_MS = 8000;
const SPEEDS = [0.8, 1, 1.2];

/** Both sides of the debate, and what each is doing right now, in words (ROOM-01). */
export function Sides({ debate, sides, floor, status }) {
  const { personality } = debate.config;
  return (
    <div className="grid w-full gap-1 sm:grid-cols-2 sm:gap-6">
      <ParticipantCard
        own
        name={duo.you}
        about={app.onboarding.difficulties[debate.difficulty]}
        side={sides.user}
        sideLabel={app.sides[sides.user]}
        active={floor === 'user'}
        status={floor === 'user' ? status : duo.status.waiting}
      />
      <ParticipantCard
        name={duo.opponent}
        about={fill(duo.opponentAbout, { personality: app.settings.debate.personalities[personality].toLowerCase() })}
        side={sides.opponent}
        sideLabel={app.sides[sides.opponent]}
        active={floor === 'opponent'}
        status={floor === 'opponent' ? status : duo.status.waiting}
      />
    </div>
  );
}

/** Somebody waits. The words say for what, and after a while that it takes longer than usual (DUO-11). */
export function Working({ stage, opening }) {
  const slow = useSlow(true, SLOW_MS);
  return (
    <div role="status" className="enter-fade flex flex-col items-center gap-3 text-center">
      <SpinnerIcon className="spin-slow size-8 text-muted" />
      <p className="display text-28">{duo.status[stage]}</p>
      <p className={cx('min-h-6 text-16', slow ? 'text-warn' : 'text-muted')}>
        {slow ? duo.slow : opening ? duo.opens : ''}
      </p>
    </div>
  );
}

/** The opponent's words, large, as they come. */
export function Answer({ turn, lang, voice, live }) {
  return (
    <div className="flex w-full max-w-measure flex-col items-start gap-4">
      <p
        lang={lang}
        aria-live="polite"
        aria-busy={turn.state === 'generating_response'}
        className={cx('answer w-full overflow-y-auto text-pretty text-20 sm:text-24', live && 'enter-fade')}
      >
        {turn.content}
      </p>
      <div className="flex min-h-touch flex-wrap items-center gap-3">
        {voice.speaking && (
          <Button onClick={voice.stop}>
            <StopIcon className="size-4" />
            {duo.stop}
          </Button>
        )}
        {voice.blocked && (
          <>
            <Button onClick={voice.resume}>
              <PlayIcon className="size-4" />
              {duo.play}
            </Button>
            <span className="text-14 text-muted">{duo.blocked}</span>
          </>
        )}
        {voice.possible && voice.status === 'idle' && turn.state !== 'generating_response' && (
          <Button variant="ghost" className="-ml-5" onClick={() => voice.play(turn)}>
            <PlayIcon className="size-4" />
            {duo.play}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The person is speaking: how loud, how long, how much is left. */
export function Speaking({ take, side, seconds, children }) {
  const left = Math.max(0, Math.ceil(seconds - take.elapsed_ms / 1000));
  return (
    <div className="enter-fade flex w-full max-w-measure flex-col items-center gap-4 text-center">
      <LiveWave level={take.level} live={take.phase === 'recording'} side={side} />
      <p className="flex items-baseline gap-3">
        <span className={cx('tabular text-title', left <= 10 && 'text-warn')}>{clock(left)}</span>
        <span className="text-14 text-muted">{solo.record.remaining}</span>
      </p>
      {take.silent && (
        <p role="alert" className="text-16 text-warn">
          {mic.silent}
        </p>
      )}
      {children}
    </div>
  );
}

/** Reading answers aloud: with the server's voice, with the one of this device, or not at all (TTS-02, FAIL-02). */
export function VoiceControls({ voice, about = duo.readAloudText }) {
  if (!voice.possible)
    return (
      <p role="status" className="flex items-center gap-2 text-14 text-muted">
        <AlertIcon className="size-4 shrink-0 text-warn" />
        {duo.noVoice}
      </p>
    );
  return (
    <div className="flex max-w-full flex-col gap-1">
      <div role="group" aria-label={duo.voiceControls} className="flex items-center gap-3 sm:gap-5">
        <Switch compact label={duo.readAloud} checked={voice.aloud} onChange={voice.setAloud} />
        {voice.aloud && (
          <SegmentedControl
            compact
            hideLabel
            label={duo.speed}
            value={String(voice.speed)}
            onChange={(value) => voice.setSpeed(Number(value))}
            options={SPEEDS.map((speed) => ({ value: String(speed), label: `${speed}×` }))}
          />
        )}
      </div>
      {voice.device && <p className="text-12 text-muted">{about}</p>}
    </div>
  );
}
