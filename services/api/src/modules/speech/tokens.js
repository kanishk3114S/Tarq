const END = /[.!?।…]["'”’)]*$/;
const COMMA = /[,;:-]["'”’)]*$/;
const EDGE = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu;

/**
 * @typedef {{raw: string, word: string, comma: boolean, end: boolean, at_ms: number | null, segment: string}} Token
 *   `word` is lowercase without signs around it. `at_ms` is measured or worked out from the segment, never made up.
 */

/** Every word that was said, in order, with the sign behind it and when it came. @param {any} transcript @returns {Token[]} */
export function tokensOf({ original_segments: segments, words }) {
  const tokens = segments.flatMap(({ id, text, start_ms: from, end_ms: to }) => {
    const parts = text.split(/\s+/).filter((part) => /[\p{L}\p{N}]/u.test(part));
    return parts.map((raw, index) => ({
      raw,
      word: raw.normalize('NFKC').toLowerCase().replaceAll('’', "'").replace(EDGE, ''),
      comma: COMMA.test(raw),
      end: END.test(raw) || index === parts.length - 1,
      at_ms: to > from ? Math.round(from + ((to - from) * index) / parts.length) : null,
      segment: id,
    }));
  });
  // Measured times only when they are for the same words. Otherwise a note could point at the wrong place.
  if (words?.length === tokens.length) tokens.forEach((token, index) => (token.at_ms = words[index].start_ms));
  return tokens;
}
