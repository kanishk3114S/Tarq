/** WCAG contrast of every pair of tokens the interface uses (PRD 30.1, A11Y-03). Reads the real token file. */
import { readFileSync } from 'node:fs';

// The colours for paper come after the ones for the screen, and are checked by eye in the print preview.
const [css] = readFileSync(new URL('../../apps/web/src/styles/tokens.css', import.meta.url), 'utf8').split(
  '@media print',
);
const colors = Object.fromEntries(
  Array.from(css.matchAll(/--color-([\w-]+): (#[0-9a-f]{6});/g), ([, name, value]) => [name, value]),
);

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (one, two) => {
  const [high, low] = [luminance(one), luminance(two)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
};

const surfaces = ['canvas', 'surface', 'raised'];
const pairs = [
  // Reading text: 4.5 to 1.
  ...['text', 'muted', 'for', 'against', 'good', 'warn', 'bad'].flatMap((color) =>
    surfaces.map((surface) => [color, surface, 4.5]),
  ),
  // Dark text on a filled button, badge or segment.
  ...['text', 'for', 'against', 'good', 'warn', 'bad'].map((surface) => ['canvas', surface, 4.5]),
  // Text inside message bubbles and avatars.
  ...['for-dim', 'against-dim'].flatMap((surface) => ['text', 'muted'].map((color) => [color, surface, 4.5])),
  // Borders that show where a control is: 3 to 1.
  ...['canvas', 'surface'].map((surface) => ['line-strong', surface, 3]),
];

/**
 * Glass and light (ADR-0026). What the eye gets is the tint over whatever is behind it, plus the sheen of the mouse, so
 * that mix is worked out here. Blur can only average colours, so the lightest and darkest things behind it are the limits.
 */
const translucent = (name) => {
  const [, r, g, b, alpha] = css.match(new RegExp(`--color-${name}: rgb\\((\\d+) (\\d+) (\\d+) / ([\\d.]+)\\);`)) ?? [];
  if (!alpha) throw new Error(`No translucent colour ${name}`);
  return { rgb: [r, g, b].map(Number), alpha: Number(alpha) };
};
const over = ({ rgb, alpha }, back) =>
  `#${[1, 3, 5]
    .map((at, index) => Math.round(rgb[index] * alpha + parseInt(back.slice(at, at + 2), 16) * (1 - alpha)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')}`;
const [glass, sheen, well] = ['glass', 'sheen', 'well'].map(translucent);
for (const behind of ['canvas', 'surface', 'raised', 'for', 'against', 'line-strong'])
  colors[`glass over ${behind}`] = over(sheen, over(glass, colors[behind]));
for (const surface of ['surface', 'raised']) colors[`lit ${surface}`] = over(sheen, colors[surface]);
colors['well in surface'] = over(well, colors.surface);
// The app (ADR-0031): the marker on the open place, the light of a side on a panel, and the far lights on the page.
const lit = translucent('lit');
colors['lit marker on glass'] = over(lit, over(glass, colors.raised));
colors['lit chip on surface'] = over(lit, colors.surface);
for (const side of ['for', 'against', 'explore'])
  colors[`lit ${side} panel`] = over(sheen, over(translucent(`tint-${side}`), colors.raised));
for (const side of ['for', 'against']) {
  colors[`lit ${side} page`] = over(translucent(`ambient-${side}`), colors.canvas);
  colors[`glass over ${side} page`] = over(sheen, over(glass, colors[`lit ${side} page`]));
}
for (const surface of Object.keys(colors).filter((name) => /^(glass over|lit|well in) /.test(name))) {
  pairs.push(...['text', 'muted'].map((color) => [color, surface, 4.5]));
  // The two marks are large shapes with a word next to them.
  pairs.push(...['for', 'against'].map((color) => [color, surface, 3]));
}
// The lightest thing that can be behind glass is the page's own light: words under the header, sheets in a folder.
colors['glass over text'] = over(sheen, over(glass, colors.text));
pairs.push(...['text', 'muted'].map((color) => [color, 'glass over text', 4.5]));
// Sheets of paper, and controls inside panels.
pairs.push(['canvas', 'paper', 4.5], ['line-strong', 'lit surface', 3], ['canvas', 'for-bright', 4.5]);

const failures = [];
for (const [front, back, minimum] of pairs) {
  if (!colors[front] || !colors[back]) throw new Error(`Unknown colour in the pair ${front} on ${back}`);
  const ratio = contrast(colors[front], colors[back]);
  if (process.argv.includes('--verbose')) console.log(`${ratio.toFixed(2)}  ${front} on ${back}  (${minimum})`);
  if (ratio < minimum) failures.push(`${front} on ${back} is ${ratio.toFixed(2)}, needs ${minimum}`);
}
if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log(`Contrast check: ${pairs.length} pairs pass.`);
