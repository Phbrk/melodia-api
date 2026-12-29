// Des sons fabriqués pour les tests : aucun enregistrement à garder dans le dépôt.
export const RATE = 22050, SCALE = [60, 62, 64, 65, 67, 69, 71, 72];
/** Joue des notes [hauteur, durée en temps] avec quelques harmoniques, sur une basse et un battement réguliers. */
export function perform(notes, { bpm = 120, rate = RATE, bass = null, detune = 0, size = 4 } = {}) {
  const beat = 60 / bpm, total = notes.reduce((s, n) => s + n[1], 0), x = new Float32Array(Math.ceil((total * beat + .8) * rate));
  const add = (midi, from, to, loud) => {
    const hz = 440 * 2 ** ((midi + detune - 69) / 12);
    for (let i = Math.floor(from * rate); i < to * rate; i++) {
      const t = i / rate, edge = Math.min(1, (t - from) / .01, (to - t) / .02);
      for (let h = 1; h <= 5; h++) x[i] += loud * edge * Math.sin(2 * Math.PI * hz * h * t) / h ** 1.3;
    }
  };
  let at = 0;
  for (const [midi, d] of notes) { if (midi) add(midi, .3 + at * beat, .3 + (at + d * .92) * beat, .3); at += d; }
  if (bass) for (let b = 0; b < total; b++) { const m = bass[Math.floor(b / size) % bass.length]; add(m + (b % size ? 7 : 0), .3 + b * beat, .3 + (b + .8) * beat, b % size ? .04 : .1); }
  return x;
}
export const TUNE = [...SCALE.map(m => [m, 1]), ...SCALE.toReversed().map(m => [m, 1])];

/** Un fichier WAV 16 bits, une voie. */
export function toWav(x, rate = RATE) {
  const b = Buffer.alloc(44 + 2 * x.length);
  b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * x.length, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(2 * rate, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(2 * x.length, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, v))), 44 + 2 * i));
  return b;
}
