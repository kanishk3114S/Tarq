import { Suspense, lazy, useRef, useState } from 'react';
import { useRead } from '../../app/useRead.js';
import { BellIcon } from '../../components/icons.jsx';
import { fill } from '../../lib/format.js';
import messages from '../../messages/app.en.json';

const load = () => import('./Inbox.jsx');
const Inbox = lazy(load);
const { inbox: copy } = messages;
const EVERY_MS = 60_000;
const MANY = 9;

/** How many messages are new, in the header of every page. What they say is only loaded when somebody looks (NOTIF-03). */
export function Bell() {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const button = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const query = useRead(['notifications'], '/notifications', { refetchInterval: EVERY_MS, refetchOnWindowFocus: true });
  const unread = query.data?.unread ?? 0;
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={unread ? fill(unread === 1 ? copy.bellOne : copy.bellMany, { count: unread }) : copy.title}
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={() => void load()}
        onClick={() => {
          setAsked(true);
          setOpen(!open);
        }}
        className="motion-press relative inline-flex size-touch items-center justify-center rounded-full text-muted hover:text-text active:scale-97"
      >
        <BellIcon className="size-5" />
        {unread > 0 && (
          <span
            key={unread}
            aria-hidden="true"
            className="enter-pop tabular absolute right-0 top-0 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-text px-1 text-12 font-medium text-canvas"
          >
            {unread > MANY ? `${MANY}+` : unread}
          </span>
        )}
      </button>
      {asked && (
        <Suspense fallback={null}>
          <Inbox open={open} onOpenChange={setOpen} button={button} query={query} />
        </Suspense>
      )}
    </>
  );
}
