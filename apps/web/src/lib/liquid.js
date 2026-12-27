/** Slow, folded ink, painted once on a small canvas that the page enlarges. No image to download, no movement. */
const WIDTH = 132;
const HEIGHT = 100;

/** Random heights on a grid. Each seed needs a few hundred of them, asked for a million times, so they are kept. */
const GRID = 64;
const grids = new Map();
const gridFor = (seed) => {
  let grid = grids.get(seed);
  if (grid) return grid;
  grid = new Float64Array(GRID * GRID);
  for (let y = 0; y < GRID; y += 1)
    for (let x = 0; x < GRID; x += 1) {
      const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
      grid[y * GRID + x] = value - Math.floor(value);
    }
  grids.set(seed, grid);
  return grid;
};
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const step = (from, to, value) => ease(Math.min(1, Math.max(0, (value - from) / (to - from))));

const noise = (x, y, grid) => {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const across = ease(x - left);
  const at = top * GRID + left;
  return mix(mix(grid[at], grid[at + 1], across), mix(grid[at + GRID], grid[at + GRID + 1], across), ease(y - top));
};
/** Three sizes of noise on top of each other. @param {number} seed @returns {(x: number, y: number) => number} */
const layers = (seed) => {
  const [large, medium, small] = [gridFor(seed), gridFor(seed + 3), gridFor(seed + 7)];
  return (x, y) => (noise(x, y, large) * 4 + noise(x * 2.1, y * 2.1, medium) * 2 + noise(x * 4.3, y * 4.3, small)) / 7;
};

/** @param {string} name a token such as "for-dim", written as #rrggbb @returns {number[]} */
const color = (name) => {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim();
  return [1, 3, 5].map((from) => parseInt(hex.slice(from, from + 2), 16) || 0);
};

/**
 * @param {HTMLCanvasElement} canvas
 * @param {'for' | 'against' | 'both'} side `both` keeps the two inks apart with a dark seam, because they never mix (D-18)
 * @param {number} seed
 */
export function paintLiquid(canvas, side, seed) {
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) return;
  const deep = color('canvas');
  const inks = Object.fromEntries(
    ['for', 'against'].map((name) => [name, [color(`${name}-dim`), color(`${name}-mid`), color(name)]]),
  );
  const bend = layers(seed);
  const ink = layers(seed + 11);
  const image = context.createImageData(WIDTH, HEIGHT);
  for (let row = 0; row < HEIGHT; row += 1) {
    for (let column = 0; column < WIDTH; column += 1) {
      const x = (column / WIDTH) * 2.4;
      const y = (row / HEIGHT) * 1.8;
      // Noise that is bent by other noise folds over itself like ink in water.
      const bendX = bend(x, y);
      const bendY = bend(x + 5.2, y + 1.3);
      const value = ink(x + bendX * 2.6, y + bendY * 2.6);
      const seam = column / WIDTH + (bendX - 0.5) * 0.5;
      const [dim, mid, bright] = inks[side === 'both' ? (seam < 0.5 ? 'for' : 'against') : side];
      const apart = side === 'both' ? step(0.01, 0.16, Math.abs(seam - 0.5)) : 1;
      const at = (row * WIDTH + column) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        let tone = mix(deep[channel], dim[channel], step(0.2, 0.45, value));
        tone = mix(tone, mid[channel], step(0.44, 0.62, value));
        tone = mix(tone, bright[channel], step(0.6, 0.76, value) * 0.85);
        image.data[at + channel] = mix(deep[channel], tone, apart);
      }
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
}
