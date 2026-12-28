// Lit un fichier WAV 16 bits, pour les mesures et les tests hors du navigateur.
export function readWav(buffer) {
  const v = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let at = 12, rate = 0, count = 1;
  while (at + 8 <= v.byteLength) {
    const id = String.fromCharCode(...buffer.subarray(at, at + 4)), size = v.getUint32(at + 4, true);
    if (id === 'fmt ') { count = v.getUint16(at + 10, true); rate = v.getUint32(at + 12, true); }
    if (id === 'data') {
      const n = Math.floor(Math.min(size, v.byteLength - at - 8) / 2 / count);
      const channels = Array.from({ length: count }, (_, c) => Float32Array.from({ length: n }, (_, i) => v.getInt16(at + 8 + 2 * (i * count + c), true) / 32768));
      return { rate, channels };
    }
    at += 8 + size + size % 2;
  }
  throw new Error('Pas de son dans ce fichier WAV');
}
