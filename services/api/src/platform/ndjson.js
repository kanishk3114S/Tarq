const MAX_LINE_CHARS = 3_000_000;

/**
 * Turn a byte stream into parsed JSON lines. Lines are bounded so a broken peer cannot exhaust memory.
 * @param {AsyncIterable<Uint8Array>} stream
 * @param {number} [maxLineChars]
 * @returns {AsyncGenerator<unknown>}
 */
export async function* readNdjson(stream, maxLineChars = MAX_LINE_CHARS) {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let buffer = '';
  for await (const chunk of stream) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line) yield JSON.parse(line);
    }
    if (buffer.length > maxLineChars) throw new RangeError('NDJSON line is too long');
  }
  buffer += decoder.decode();
  if (buffer.trim()) yield JSON.parse(buffer);
}
