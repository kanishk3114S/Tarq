import { useLayoutEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router';
import { TranscriptIcon } from '../../components/icons.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { Badge, SideBadge } from '../../components/ui/display.jsx';
import { SideLight } from '../../components/ui/InteractiveSurface.jsx';
import { Sheet } from '../../components/ui/overlays.jsx';
import { cx } from '../../lib/cx.js';
import { fill } from '../../lib/format.js';
import app from '../../messages/app.en.json';
import messages from '../../messages/room.en.json';

const { frame, duo } = messages;
const SWIPE = 32;

/** The rail and the bar at the bottom step aside while a room is open (PRD 27). */
export function useWholeScreen() {
  const setBare = /** @type {(bare: boolean) => void} */ (useOutletContext());
  useLayoutEffect(() => {
    setBare(true);
    return () => setBare(false);
  }, [setBare]);
}

const Dot = ({ tone }) => (
  <span
    aria-hidden="true"
    className={cx(
      'size-2 shrink-0 rounded-full',
      { good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad', off: 'bg-line-strong' }[tone],
    )}
  />
);

/** Topic, how much is left, the connection and the microphone, always in words (ROOM-01). */
function TopBar({ debate, line, mic, progress, onLeave, onEnd }) {
  const [open, setOpen] = useState(false);
  const steady = line === 'live' || line === 'polling';
  return (
    <header className="glass col-span-full z-sticky border-b border-hairline">
      <div className="flex items-start gap-3 px-4 py-2 sm:px-6">
        <button
          type="button"
          aria-expanded={open}
          title={frame.expand}
          onClick={() => setOpen(!open)}
          className="min-h-touch min-w-0 grow py-2 text-start"
        >
          <h1 lang={debate.language} className={cx('display text-18', !open && 'truncate')}>
            {debate.topic.proposition}
          </h1>
        </button>
        {onEnd && (
          <Button variant="ghost" className="shrink-0 px-3" aria-label={frame.end} onClick={onEnd}>
            {frame.menu}
          </Button>
        )}
        <Button variant="secondary" className="shrink-0" onClick={onLeave}>
          {frame.leave}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 pb-2 text-14 text-muted sm:px-6">
        <SideBadge side={debate.user_position} label={app.sides[debate.user_position]} />
        {progress && <span className="tabular text-text">{progress}</span>}
        <span role="status" className="inline-flex items-center gap-2">
          <Dot tone={{ on: 'bad', paused: 'warn', off: 'off' }[mic]} />
          <span className={cx(mic === 'on' && 'font-medium text-text')}>{frame.mic[mic]}</span>
        </span>
        <span role="status" className={cx('inline-flex items-center gap-2', steady && 'max-sm:sr-only')}>
          <Dot tone={line === 'live' ? 'good' : line === 'closed' ? 'off' : 'warn'} />
          {frame.line[line]}
        </span>
      </div>
    </header>
  );
}

/**
 * The room every mode sits in (PRD 29.1): what it is about on top, what happens now in the middle, what was said at the
 * side or in a sheet, and the controls within reach of a thumb.
 * @param {{debate: any, line: string, mic: 'on' | 'paused' | 'off', progress?: string, onLeave: () => void, onEnd?: () => void,
 *   lit?: 'for' | 'against' | 'explore', people?: import('react').ReactNode, children: import('react').ReactNode, dock?: import('react').ReactNode,
 *   aside?: {title: string, count?: number, content: import('react').ReactNode | ((close: () => void) => import('react').ReactNode)}}} props `lit` is the side that has the floor, and `people` stay in sight while the middle scrolls.
 */
export function RoomFrame({ debate, line, mic, progress, onLeave, onEnd, lit, people, children, dock, aside }) {
  useWholeScreen();
  const [open, setOpen] = useState(false);
  const [seen, setSeen] = useState(aside?.count ?? 0);
  const from = useRef(/** @type {number | null} */ (null));
  const count = aside?.count ?? 0;
  const fresh = open ? 0 : Math.max(0, count - seen);
  const show = (next) => {
    setOpen(next);
    setSeen(count);
  };
  /** What stands in the sheet may close it, for example to answer a message. */
  const inAside = (close) => (typeof aside.content === 'function' ? aside.content(close) : aside.content);
  return (
    <div className={cx('room', aside && 'room-wide')}>
      <TopBar debate={debate} line={line} mic={mic} progress={progress} onLeave={onLeave} onEnd={onEnd} />
      <section aria-label={frame.stage} className="relative isolate flex min-h-0 flex-col">
        <SideLight side={lit ?? debate.user_position} />
        {people && <div className="shrink-0 border-b border-hairline px-4 py-2 sm:px-8">{people}</div>}
        <div data-room-scroll className="min-h-0 grow overflow-y-auto overscroll-contain">
          <div className="mx-auto flex min-h-full w-full max-w-page flex-col items-center justify-center gap-6 px-4 py-6 sm:px-8">
            {children}
          </div>
        </div>
      </section>
      {aside && (
        <aside aria-label={aside.title} className="room-aside min-h-0 border-l border-hairline bg-surface">
          {inAside(() => {})}
        </aside>
      )}
      {(dock || aside) && (
        <footer
          aria-label={frame.controls}
          role="group"
          className="dock-gap glass z-dock border-t border-hairline px-4 pt-2 sm:px-6"
        >
          {aside && (
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => show(true)}
              onPointerDown={(event) => {
                from.current = event.clientY;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerUp={(event) => {
                if (from.current !== null && from.current - event.clientY > SWIPE) show(true);
                from.current = null;
              }}
              className="room-handle motion-press mx-auto min-h-touch touch-none flex-col items-center justify-center gap-1 rounded-control px-4 text-14 text-muted hover:text-text"
            >
              <span aria-hidden="true" className="h-1 w-10 rounded-full bg-line-strong" />
              <span className="inline-flex items-center gap-2">
                <TranscriptIcon className="size-4" />
                {aside.title}
                {fresh > 0 && (
                  <Badge tone="good">
                    <span className="tabular">{fresh}</span>
                    <span className="sr-only">{fill(duo.openNew, { count: fresh })}</span>
                  </Badge>
                )}
              </span>
            </button>
          )}
          {dock}
        </footer>
      )}
      {aside && (
        <Sheet open={open} onOpenChange={show} title={aside.title} closeLabel={app.common.back}>
          <div className="mt-3">{inAside(() => show(false))}</div>
        </Sheet>
      )}
    </div>
  );
}
