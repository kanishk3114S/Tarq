/** Slow, folded ink, painted once on a small canvas that the page enlarges. No image to download, no movement. */
const WIDTH = 132;
const HEIGHT = 100;

const hash = (x, y, seed) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453;
  return value - Math.floor(value);
};
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;
const step = (from, to, value) => ease(Math.min(1, Math.max(0, (value - from) / (to - from))));

const noise = (x, y, seed) => {
  const left = Math.floor(x);
  const top = Math.floor(y);
  const across = ease(x - left);
  return mix(
    mix(hash(left, top, seed), hash(left + 1, top, seed), across),
    mix(hash(left, top + 1, seed), hash(left + 1, top + 1, seed), across),
    ease(y - top),
  );
};
const layered = (x, y, seed) =>
  (noise(x, y, seed) * 4 + noise(x * 2.1, y * 2.1, seed + 3) * 2 + noise(x * 4.3, y * 4.3, seed + 7)) / 7;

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
  const image = context.createImageData(WIDTH, HEIGHT);
  for (let row = 0; row < HEIGHT; row += 1) {
    for (let column = 0; column < WIDTH; column += 1) {
      const x = (column / WIDTH) * 2.4;
      const y = (row / HEIGHT) * 1.8;
      // Noise that is bent by other noise folds over itself like ink in water.
      const bendX = layered(x, y, seed);
      const bendY = layered(x + 5.2, y + 1.3, seed);
      const value = layered(x + bendX * 2.6, y + bendY * 2.6, seed + 11);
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
