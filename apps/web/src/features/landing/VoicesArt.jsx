import { useId } from 'react';
import { BAR_WIDTH, BARS, STAGE } from './voices.js';

const middle = { x: STAGE.width / 2, y: STAGE.height / 2 };

/** Light falls from above: the ends of a bar are bright and its body is clear, the way a glass rod looks. */
const Fill = ({ id, color }) => (
  <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
    <stop offset="0" stopColor={color} stopOpacity="0.95" />
    <stop offset="0.3" stopColor={color} stopOpacity="0.42" />
    <stop offset="0.7" stopColor={color} stopOpacity="0.3" />
    <stop offset="1" stopColor={color} stopOpacity="0.62" />
  </linearGradient>
);

/** The finished hero picture as plain SVG. The 3D scene is only a richer version of it (3D-03). */
export function VoicesArt() {
  const id = useId();
  return (
    <svg
      viewBox={`0 0 ${STAGE.width} ${STAGE.height}`}
      className="absolute left-1/2 h-full w-auto max-w-none -translate-x-1/2"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <Fill id={`${id}for`} color="var(--color-for)" />
        <Fill id={`${id}against`} color="var(--color-against)" />
      </defs>
      {['for', 'against'].map((voice) => (
        <g key={voice} data-side={voice}>
          {BARS.filter(({ side }) => side === voice).map(({ x, height, strength }) => (
            <g key={x} opacity={strength} transform={`translate(${middle.x + x} ${middle.y - height / 2})`}>
              <rect
                x={-BAR_WIDTH / 2}
                width={BAR_WIDTH}
                height={height}
                rx={BAR_WIDTH / 2}
                fill={`url(#${id}${voice})`}
              />
              <path
                d={`M${-BAR_WIDTH / 2 + 2.2} ${BAR_WIDTH / 2}V${height - BAR_WIDTH / 2}`}
                className="stroke-text"
                strokeOpacity="0.34"
                strokeLinecap="round"
              />
            </g>
          ))}
        </g>
      ))}
    </svg>
  );
}
