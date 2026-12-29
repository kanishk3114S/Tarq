const HEADER = 44;

/** Our own voices send plain WAV files with one 44-byte header. @param {Buffer[]} parts */
function joinWav(parts) {
  const plain = (part) =>
    part.length > HEADER && part.toString('latin1', 0, 4) === 'RIFF' && part.toString('latin1', 36, 40) === 'data';
  if (!parts.every(plain)) return null;
  const header = Buffer.from(parts[0].subarray(0, HEADER));
  if (parts.some((part) => !part.subarray(20, 36).equals(header.subarray(20, 36)))) return null;
  const sound = Buffer.concat(parts.map((part) => part.subarray(HEADER)));
  header.writeUInt32LE(36 + sound.length, 4);
  header.writeUInt32LE(sound.length, 40);
  return Buffer.concat([header, sound]);
}

/** One file from several sentences, or null for a container that cannot simply be joined. @param {Buffer[]} parts @param {string} mime */
export function join(parts, mime) {
  if (mime === 'audio/wav') return joinWav(parts);
  // MP3 is a row of independent frames.
  return mime === 'audio/mpeg' ? Buffer.concat(parts) : null;
}
