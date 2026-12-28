import { useEffect, useRef } from 'react';
import { cx } from '../../lib/cx.js';
import { reducedMotion } from '../../lib/motion.js';
import { onEnter } from '../../lib/on-screen.js';

/** Fades and rises once when it scrolls into view. `delay` in ms lets neighbours follow each other. */
export function Reveal({ as: Tag = 'div', delay = 0, ...rest }) {
  const element = useRef(null);
  useEffect(
    () =>
      onEnter(element.current, () => {
        if (reducedMotion()) return;
        element.current?.animate?.([{ opacity: 0, transform: 'translateY(12px)' }, {}], {
          duration: 420,
          delay,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'backwards',
        });
      }),
    [delay],
  );
  return <Tag ref={element} {...rest} />;
}

/**
 * A panel that catches the light of the mouse, and with `lean` turns a little towards it. lib/pointer.js does the work.
 * @param {{as?: import('react').ElementType, lean?: boolean} & import('react').HTMLAttributes<HTMLElement>} props
 */
export const Surface = ({ as: Tag = 'div', lean = false, className, ...rest }) => (
  <Tag {...rest} data-follow="" className={cx('panel rim sheen', lean && 'lean', className)} />
);

/** The light behind a page: far away, slow, and only decoration. One per page. */
export const Ambient = () => <div aria-hidden="true" data-ambient="" className="ambient" />;

/** Light in the colour of a side on the surface around it. @param {{side: 'for' | 'against' | 'explore'}} props */
export const SideLight = ({ side }) => (
  <span aria-hidden="true" data-side={side} className="side-lights">
    {['for', 'against', 'explore'].map((name) => (
      <span key={name} data-light={name} />
    ))}
  </span>
);
