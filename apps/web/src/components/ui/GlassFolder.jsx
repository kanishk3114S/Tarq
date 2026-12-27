import { useEffect, useId, useRef, useState } from 'react';
import { cx } from '../../lib/cx.js';
import { paintLiquid } from '../../lib/liquid.js';
import { PlusIcon } from '../icons.jsx';

/** Outlines in shares of their own box, so they fit any width. The back has its tab on the left, the glass on the right. */
const BACK =
  'M0 .072Q0 0 .055 0H.32C.36 0 .375 .026 .39 .052C.405 .078 .42 .104 .46 .104H.945Q1 .104 1 .176V.928Q1 1 .945 1H.055Q0 1 0 .928Z';
const FRONT =
  'M0 .25Q0 .14 .055 .14H.5C.545 .14 .555 .105 .57 .07C.585 .035 .6 0 .64 0H.945Q1 0 1 .11V.89Q1 1 .945 1H.055Q0 1 0 .89Z';

/** Under the ink, and the tint of the glass in front. */
const TONES = {
  for: { back: 'bg-for-dim', tint: 'var(--color-for-dim)' },
  against: { back: 'bg-against-dim', tint: 'var(--color-against-dim)' },
  both: { back: 'bg-raised', tint: 'var(--color-canvas)' },
};

const Outline = ({ path, id }) => (
  <svg
    viewBox="0 0 1 1"
    preserveAspectRatio="none"
    className="pointer-events-none absolute inset-0 size-full overflow-visible"
    aria-hidden="true"
    focusable="false"
  >
    <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stopColor="var(--color-rim-bright)" />
      <stop offset="0.5" stopColor="var(--color-rim)" />
    </linearGradient>
    <path d={path} fill="none" stroke={`url(#${id})`} vectorEffect="non-scaling-stroke" />
  </svg>
);

function Ink({ side, seed }) {
  const canvas = useRef(null);
  useEffect(() => {
    const wait = window.requestIdleCallback ?? ((run) => setTimeout(run, 200));
    const cancel = window.cancelIdleCallback ?? clearTimeout;
    const job = wait(() => canvas.current && paintLiquid(canvas.current, side, seed));
    return () => cancel(job);
  }, [side, seed]);
  return <canvas ref={canvas} aria-hidden="true" className="absolute inset-0 size-full" />;
}

/**
 * A folder with three sheets behind smoked glass. Hovering lifts the sheets a little, opening fans them out, and
 * picking a sheet brings it to the front. Closed sheets cannot be reached with Tab. Escape closes the folder.
 * @param {{name: string, lang?: string, side: 'for' | 'against' | 'both', seed?: number, heading?: 'h2' | 'h3',
 *   sheets: {title: string, text: string}[], defaultOpen?: boolean,
 *   messages: {open: string, close: string, sheets: string}}} props three sheets, the first one ends up in front
 */
export function GlassFolder({
  name,
  lang,
  side,
  seed = 1,
  heading: Heading = 'h3',
  sheets,
  defaultOpen = false,
  messages,
}) {
  const id = useId();
  const front = useRef(null);
  const [open, setOpen] = useState(defaultOpen);
  /** Which sheet lies where, from back to front. */
  const [order, setOrder] = useState(() => sheets.map((_, index) => index).toReversed());
  const top = order.at(-1);

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Escape is a shortcut for the button inside
    <div
      className="folder"
      data-follow=""
      data-open={open || undefined}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        front.current.focus();
      }}
    >
      <svg width="0" height="0" className="absolute" aria-hidden="true" focusable="false">
        <clipPath id={`${id}back`} clipPathUnits="objectBoundingBox">
          <path d={BACK} />
        </clipPath>
        <clipPath id={`${id}front`} clipPathUnits="objectBoundingBox">
          <path d={FRONT} />
        </clipPath>
      </svg>
      <div className="folder-back">
        <div className={cx('absolute inset-0', TONES[side].back)} style={{ clipPath: `url(#${id}back)` }}>
          <Ink side={side} seed={seed} />
        </div>
        <Outline path={BACK} id={`${id}rim-back`} />
      </div>

      <div role="group" aria-label={`${name}: ${messages.sheets}`} id={`${id}sheets`} inert={!open}>
        {sheets.map(({ title, text }, index) => (
          <button
            key={title}
            type="button"
            lang={lang}
            aria-pressed={open && index === top}
            data-behind={index === top ? undefined : ''}
            onClick={() => setOrder((now) => [...now.filter((other) => other !== index), index])}
            className={cx('folder-sheet', index === top ? 'bg-text' : 'bg-paper')}
            style={{ '--place': order.indexOf(index), zIndex: order.indexOf(index) + 1 }}
          >
            <span className="block text-16 font-medium">{title}</span>
            <span className="mt-1 block text-14 text-canvas/80">{text}</span>
          </button>
        ))}
      </div>

      <div className="folder-front">
        <div className="folder-glass" style={{ clipPath: `url(#${id}front)`, '--tint': TONES[side].tint }} />
        <Outline path={FRONT} id={`${id}rim-front`} />
        <Heading>
          <button
            ref={front}
            type="button"
            aria-expanded={open}
            aria-controls={`${id}sheets`}
            onClick={() => setOpen((now) => !now)}
            className="folder-button"
          >
            <span>
              <span lang={lang} className="display block text-28">
                {name}
              </span>
              <span className="mt-1 block text-14 text-muted">{open ? messages.close : messages.open}</span>
            </span>
            <span
              aria-hidden="true"
              className="inline-flex size-touch shrink-0 items-center justify-center rounded-full bg-text text-canvas shadow-button"
            >
              <PlusIcon className={cx('motion-press size-5', open && 'rotate-45')} />
            </span>
          </button>
        </Heading>
      </div>
    </div>
  );
}
