import { reducedMotion } from './motion.js';

const MOUSE = '(hover: hover) and (pointer: fine)';

/**
 * Tells everything marked `data-follow` where the mouse is, through CSS variables. One listener for the whole page, at
 * most one update per frame, and React never renders. Touch, pens and reduced motion are left alone (MOTION-03).
 * @returns {() => void} stop
 */
export function followPointer() {
  if (!window.matchMedia(MOUSE).matches) return () => {};
  /** @type {HTMLElement[]} */
  let lit = [];
  /** The light behind the page. It moves with the mouse wherever that is. @type {HTMLElement | null} */
  let ambient = null;
  let from = null;
  let frame = 0;
  let x = 0;
  let y = 0;

  const release = (keep = []) => {
    for (const element of lit) if (!keep.includes(element)) delete element.dataset.lit;
    lit = keep;
  };
  const draw = () => {
    frame = 0;
    // All reading before all writing, so the browser lays the page out at most once.
    const boxes = lit.map((element) => element.getBoundingClientRect());
    const { innerWidth, innerHeight } = window;
    const share = (value) => Math.max(-1, Math.min(1, value)).toFixed(3);
    ambient?.style.setProperty('--tx', share((x / innerWidth) * 2 - 1));
    ambient?.style.setProperty('--ty', share((y / innerHeight) * 2 - 1));
    lit.forEach((element, index) => {
      const { left, top, width, height } = boxes[index];
      element.style.setProperty('--tx', share(((x - left) / width) * 2 - 1));
      element.style.setProperty('--ty', share(((y - top) / height) * 2 - 1));
      element.dataset.lit = '';
    });
  };
  const move = (event) => {
    if (event.pointerType !== 'mouse' || reducedMotion()) return;
    x = event.clientX;
    y = event.clientY;
    if (event.target !== from) {
      from = event.target;
      ambient = document.querySelector('[data-ambient]');
      const chain = [];
      for (let at = from.closest?.('[data-follow]'); at; at = at.parentElement?.closest('[data-follow]'))
        chain.push(at);
      release(chain);
    }
    if (lit.length || ambient) frame ||= requestAnimationFrame(draw);
  };
  const leave = () => {
    from = null;
    release();
  };
  document.addEventListener('pointermove', move, { passive: true });
  document.documentElement.addEventListener('pointerleave', leave);
  return () => {
    cancelAnimationFrame(frame);
    leave();
    document.removeEventListener('pointermove', move);
    document.documentElement.removeEventListener('pointerleave', leave);
  };
}
