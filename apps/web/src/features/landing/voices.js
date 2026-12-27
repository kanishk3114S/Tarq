/**
 * Two voices that meet at one line. The drawing and the 3D scene are both made from these numbers, on a stage of
 * 2080 by 400 with the line in the middle, so one can take the place of the other without anything moving. The height
 * always fills the box and the sides run off a narrow screen.
 */
export const STAGE = { width: 2080, height: 400 };
export const BAR_WIDTH = 10;
const STEP = 23;
const FIRST = 30;
const COUNT = 44;

/** Loud a little away from the line, quiet at the edges, with the unevenness of real speech. */
const loudness = (index, seed) => {
  const away = index / (COUNT - 1);
  const swell = Math.min(1, 0.34 + away * 4.4) * (1 - away ** 1.4 * 0.86);
  const syllable = Math.abs(Math.sin(index * 1.13 + seed) * Math.cos(index * 0.37 + seed * 2));
  return swell * (0.3 + 0.7 * syllable ** 0.8);
};

/** `x` from the line, `height` in stage units, `strength` from 0 to 1: bars near the line are the clearest. */
export const BARS = ['for', 'against'].flatMap((side) =>
  Array.from({ length: COUNT }, (_, index) => ({
    side,
    x: (side === 'for' ? -1 : 1) * (FIRST + index * STEP),
    height: Math.round(28 + 330 * loudness(index, side === 'for' ? 0.7 : 2.3)),
    strength: Number((1 - 0.94 * (index / (COUNT - 1)) ** 0.8).toFixed(2)),
  })),
);
