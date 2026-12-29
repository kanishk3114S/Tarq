import { useEffect, useRef } from 'react';
import { cx } from '../../lib/cx.js';

const BARS = 48;
const STEP_MS = 70;
const TONES = { for: 'bg-for', against: 'bg-against', explore: 'bg-text' };

/**
 * The voice as it is right now, newest in the middle and moving outwards (VOICE-04). It draws what the microphone
 * measures and stands still without one. React is not asked for every step: the bars are moved directly.
 * @param {{level: () => number, live: boolean, side?: 'for' | 'against' | 'explore', className?: string}} props
 */
export function LiveWave({ level, live, side = 'explore', className }) {
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    const bars = /** @type {HTMLElement[]} */ (Array.from(box.current?.children ?? []));
    const half = Array.from({ length: BARS / 2 }, () => 0);
    const draw = () =>
      bars.forEach((bar, index) => {
        const place = index < BARS / 2 ? BARS / 2 - 1 - index : index - BARS / 2;
        bar.style.transform = `scaleY(${Math.max(0.03, half[place])})`;
      });
    draw();
    if (!live) return undefined;
    let last = 0;
    let frame = requestAnimationFrame(function step(now) {
      if (now - last >= STEP_MS) {
        last = now;
        half.unshift(level());
        half.pop();
        draw();
      }
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [level, live]);
  return (
    <div
      ref={box}
      aria-hidden="true"
      className={cx('wave flex h-24 w-full items-center justify-center gap-1', className)}
    >
      {Array.from({ length: BARS }, (_, index) => (
        <span
          key={index}
          className={cx('h-full min-w-0 max-w-1 grow rounded-full', TONES[side], !live && 'opacity-45')}
        />
      ))}
    </div>
  );
}
