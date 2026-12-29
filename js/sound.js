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

/**
 * Comme `resample`, au fil de l'écoute : seul le son réduit est gardé, quatre fois plus léger. Rend {push, end}.
 * `push(x)` ajoute un morceau de son, `end()` rend le tout.
 */
export function createResampler(from, to = RATE) {
  // On avance d'un nombre entier d'échantillons des deux côtés, avec une marge que le filtre voit sans l'écrire.
  const gcd = (a, b) => b ? gcd(b, a % b) : a, unit = from / gcd(from, to), pad = unit * Math.ceil(1000 / unit), block = unit * Math.ceil(from / unit);
  const done = [], room = new Float32Array(2 * pad + block);
  let size = 0, before = 0;                                  // `before` : la marge déjà écrite, au début de `room`
  const write = until => done.push(resample(room.subarray(0, size), from, to).slice(before * to / from, until));
  const join = parts => {
    const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.length; }
    return all;
  };
  return {
    push(x) {
      for (let i = 0; i < x.length;) {
        const n = Math.min(x.length - i, room.length - size);
        room.set(x.subarray(i, i + n), size);
        size += n; i += n;
        if (size < room.length) continue;
        write((size - pad) * to / from);
        room.copyWithin(0, size - 2 * pad);
        size = 2 * pad; before = pad;
      }
    },
    end() { write(); return join(done); },
  };
}

/** Porte le plus fort du son à 0,9. Rend null s'il est silencieux. */
export function normalize(x) {
  let top = 0;
  for (const v of x) top = Math.max(top, Math.abs(v));
  if (top < 1e-4) return null;
  return x.map(v => v * .9 / top);
}
