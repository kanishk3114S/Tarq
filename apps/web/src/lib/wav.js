/** Speech recognition works at this rate, so nothing it needs is lost. */
const RATE = 16_000;

/** Samples from -1 to 1 as a 16 bit mono WAV file. @param {Float32Array[]} parts @param {number} rate */
export function encodeWav(parts, rate) {
  const count = parts.reduce((sum, { length }) => sum + length, 0);
  const view = new DataView(new ArrayBuffer(44 + count * 2));
  const text = (at, value) =>
    Array.from(value).forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + count * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, count * 2, true);
  let at = 44;
  for (const part of parts) {
    for (const sample of part) {
      view.setInt16(at, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
      at += 2;
    }
  }
  return new Blob([view], { type: 'audio/wav' });
}

/**
 * One file from the parts of a take that was paused or cut off. Two recorded files cannot simply be put one after the
 * other, so they are read and written again.
 * @param {Blob[]} files @returns {Promise<{blob: Blob, duration_ms: number}>}
 */
export async function joinFiles(files) {
  const context = new OfflineAudioContext(1, 1, RATE);
  const parts = [];
  for (const file of files) {
    try {
      parts.push((await context.decodeAudioData(await file.arrayBuffer())).getChannelData(0));
    } catch {
      // A part that broke off within its first second holds no sound. The others are still good.
    }
  }
  const count = parts.reduce((sum, { length }) => sum + length, 0);
  return { blob: encodeWav(parts, RATE), duration_ms: Math.round((count / RATE) * 1000) };
}
