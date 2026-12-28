// Préparation du son : une seule voie, une cadence basse, un volume égal.
export const RATE = 11025;                                   // de quoi entendre jusqu'à 5 500 Hz : assez pour une mélodie

/** Mélange les voies d'un enregistrement en une seule. */
export function mixDown(channels) {
  if (channels.length === 1) return channels[0];
  return Float32Array.from(channels[0], (_, i) => channels.reduce((s, c) => s + c[i], 0) / channels.length);
}

/** Change la cadence d'un son, en retirant d'abord les aigus qu'elle ne peut pas porter. */
export function resample(x, from, to = RATE) {
  if (from === to) return Float32Array.from(x);
  const cut = Math.min(1, to / from) * .94, reach = Math.ceil(12 / cut), fine = 256;
  // Filtre calculé une fois, sur une grille fine.
  const kernel = new Float32Array((2 * reach + 1) * fine + 1);
  for (let i = 0; i < kernel.length; i++) {
    const t = i / fine - reach, a = Math.PI * t * cut;
    kernel[i] = Math.abs(t) > reach ? 0 : (a ? Math.sin(a) / a : 1) * cut * (.5 + .5 * Math.cos(Math.PI * t / reach));
  }
  const out = new Float32Array(Math.floor(x.length * to / from));
  for (let i = 0; i < out.length; i++) {
    const at = i * from / to, first = Math.max(0, Math.ceil(at - reach)), last = Math.min(x.length - 1, Math.floor(at + reach));
    let sum = 0, k = Math.round((first - at + reach) * fine);
    for (let j = first; j <= last; j++, k += fine) sum += x[j] * kernel[k];
    out[i] = sum;
  }
  return out;
}

/** Porte le plus fort du son à 0,9. Rend null s'il est silencieux. */
export function normalize(x) {
  let top = 0;
  for (const v of x) top = Math.max(top, Math.abs(v));
  if (top < 1e-4) return null;
  return x.map(v => v * .9 / top);
}
