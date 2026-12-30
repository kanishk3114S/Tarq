/** Counting words the same way as the server (services/api/src/platform/words.js). A test holds the two together. */
const QUOTES = { '\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"', '\u2026': '...' };
const KEPT = /[\p{L}\p{N}\p{M}]/u;

/** Tokens with a letter or a digit, in any script. The same count as Python's `core/text.py`. @param {string} text */
export const wordsOf = (text) => text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token));

/** Lowercase, one form of Unicode, no punctuation. @param {string} text */
export const normalise = (text) =>
  Array.from(text.replace(/[\u2018\u2019\u201c\u201d\u2026]/g, (sign) => QUOTES[sign]).normalize('NFKC'), (sign) =>
    KEPT.test(sign) ? sign.toLowerCase() : ' ',
  )
    .join('')
    .split(/\s+/)
    .filter(Boolean);

const SENTENCE = /[^.!?।\n]+[.!?।]*["'”’)]*/g;

/** @param {string} text */
export const sentencesOf = (text) =>
  (text.match(SENTENCE) ?? [text]).map((sentence) => sentence.trim()).filter(Boolean);

/** Fewest words to add, remove or replace. @param {string[]} from @param {string[]} to */
function distance(from, to) {
  let previous = Array.from({ length: to.length + 1 }, (_, i) => i);
  for (const [row, left] of from.entries()) {
    const current = [row + 1];
    for (const [column, right] of to.entries()) {
      current.push(Math.min(previous[column] + Number(left !== right), previous[column + 1] + 1, current[column] + 1));
    }
    previous = current;
  }
  return previous.at(-1);
}

/** Changed words as a share of what was heard, 0 to 1. Case and punctuation do not count. @param {string} original @param {string} corrected */
export function changeRatio(original, corrected) {
  const [from, to] = [normalise(original), normalise(corrected)];
  if (!from.length) return to.length ? 1 : 0;
  return Math.min(1, Number((distance(from, to) / from.length).toFixed(4)));
}
