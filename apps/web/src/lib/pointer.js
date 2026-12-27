const MOUSE = '(hover: hover) and (pointer: fine)';
const STILL = '(prefers-reduced-motion: reduce)';

/**
 * Tells everything marked `data-follow` where the mouse is, through CSS variables. One listener for the whole page, at
 * most one update per frame, and React never renders. Touch, pens and reduced motion are left alone (MOTION-03).
 * @returns {() => void} stop
 */
export function followPointer() {
  if (!window.matchMedia(MOUSE).matches) return () => {};
  const still = window.matchMedia(STILL);
  /** @type {HTMLElement[]} */
  let lit = [];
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
    lit.forEach((element, index) => {
      const { left, top, width, height } = boxes[index];
      const share = (value) => Math.max(-1, Math.min(1, value)).toFixed(3);
      element.style.setProperty('--tx', share(((x - left) / width) * 2 - 1));
      element.style.setProperty('--ty', share(((y - top) / height) * 2 - 1));
      element.dataset.lit = '';
    });
  };
  const move = (event) => {
    if (event.pointerType !== 'mouse' || still.matches) return;
    x = event.clientX;
    y = event.clientY;
    if (event.target !== from) {
      from = event.target;
      const chain = [];
      for (let at = from.closest?.('[data-follow]'); at; at = at.parentElement?.closest('[data-follow]'))
        chain.push(at);
      release(chain);
    }
    if (lit.length) frame ||= requestAnimationFrame(draw);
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
