import { useEffect, useRef } from 'react';
import { cx } from '../../lib/cx.js';
import { fill } from '../../lib/format.js';
import { reducedMotion } from '../../lib/motion.js';
import { onEnter } from '../../lib/on-screen.js';
import { LEVEL_TOPS, MAX_SCORE, levelIndex } from './levels.js';

const RADIUS = 86;
const LENGTH = Math.PI * RADIUS;
const DURATION = 900;
const at = (score, radius) => {
  const angle = Math.PI * (1 - score / MAX_SCORE);
  return `${(100 + radius * Math.cos(angle)).toFixed(2)} ${(100 - radius * Math.sin(angle)).toFixed(2)}`;
};
const ARC = `M${at(0, RADIUS)}A${RADIUS} ${RADIUS} 0 0 1 ${at(MAX_SCORE, RADIUS)}`;
/** One tick for every 4 points, longer where a level ends. */
const TICKS = Array.from({ length: MAX_SCORE / 4 + 1 }, (_, index) => index * 4);

/**
 * A half circle from 0 to 96. With `animate` it fills once when it scrolls into view, and pressing it skips to the end.
 * The final number is what stands in the page: the animation writes to the drawing directly and never renders React.
 * @param {{score: number, levelNames: string[], messages: {outOf: string, label: string}, animate?: boolean}} props
 */
export function ScoreDial({ score, levelNames, messages, animate = false }) {
  const figure = useRef(null);
  const arc = useRef(null);
  const number = useRef(null);
  const finish = useRef(() => {});
  const index = levelIndex(score);
  const rest = LENGTH * (1 - score / MAX_SCORE);

  useEffect(() => {
    if (!animate) return undefined;
    let frame;
    const show = (share) => {
      if (arc.current) arc.current.style.strokeDashoffset = LENGTH * (1 - (score * share) / MAX_SCORE);
      if (number.current) number.current.textContent = Math.round(score * share);
    };
    const stop = onEnter(figure.current, () => {
      if (reducedMotion()) return;
      show(0);
      let start;
      const step = (now) => {
        start ??= now + 250;
        const passed = Math.min(1, Math.max(0, now - start) / DURATION);
        show(1 - (1 - passed) ** 3);
        if (passed < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    finish.current = () => {
      cancelAnimationFrame(frame);
      if (frame) show(1);
    };
    return () => {
      stop();
      finish.current();
      finish.current = () => {};
    };
  }, [animate, score]);

  return (
    <figure
      ref={figure}
      role="img"
      aria-label={fill(messages.label, { score, max: MAX_SCORE, level: levelNames[index] })}
      className="w-full"
      onPointerDown={() => finish.current()}
    >
      <svg viewBox="0 0 200 104" className="block w-full" aria-hidden="true">
        {TICKS.map((tick) => (
          <path
            key={tick}
            d={`M${at(tick, LEVEL_TOPS.includes(tick) || tick === 0 ? 70 : 73)}L${at(tick, 77)}`}
            className={cx(tick <= score ? 'stroke-text' : 'stroke-line-strong')}
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        ))}
        <path d={ARC} fill="none" strokeWidth="7" strokeLinecap="round" className="stroke-hairline" />
        {score > 0 && (
          <path
            ref={arc}
            d={ARC}
            fill="none"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={LENGTH}
            style={{ strokeDashoffset: rest }}
            className="stroke-text"
          />
        )}
      </svg>
      <div aria-hidden="true" className="-mt-12 flex flex-col items-center">
        <span ref={number} className="tabular text-48">
          {score}
        </span>
        <span className="text-14 text-muted">{fill(messages.outOf, { max: MAX_SCORE })}</span>
        <span className="mt-1 text-16 font-medium">{levelNames[index]}</span>
      </div>
    </figure>
  );
}
