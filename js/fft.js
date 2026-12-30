// Transformée de Fourier rapide, sans dépendance.

/**
 * Prépare le calcul du spectre de trames de `size` échantillons (une puissance de 2).
 * Rend une fonction (x, start, out) qui écrit dans `out` le module du spectre de la trame
 * commençant à `start`. Hors du signal, le son vaut zéro.
 * `span` : la part écoutée, au milieu de la trame. Plus courte, elle sépare mieux les notes rapides.
 */
export function createSpectrum(size, span = size) {
  const half = size >> 1, bits = Math.log2(half);
  if (!Number.isInteger(bits)) throw new Error('size doit être une puissance de 2');
  const window = Float32Array.from({ length: size }, (_, i) => { const k = i - (size - span) / 2; return k < 0 || k >= span ? 0 : .5 - .5 * Math.cos(2 * Math.PI * k / span); });
  const gain = 4 / span;                                     // une sinusoïde d'amplitude 1 donne 1
  const swap = Uint32Array.from({ length: half }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= (i >> b & 1) << (bits - 1 - b); return r; });
  const cos = Float64Array.from({ length: half }, (_, i) => Math.cos(2 * Math.PI * i / size));
  const sin = Float64Array.from({ length: half }, (_, i) => -Math.sin(2 * Math.PI * i / size));
  const re = new Float64Array(half), im = new Float64Array(half);
  return (x, start, out) => {
    // Le signal est réel : ses échantillons pairs et impairs forment un signal complexe deux fois plus court.
    for (let i = 0; i < half; i++) {
      const a = start + 2 * i, j = swap[i];
      re[j] = (x[a] ?? 0) * window[2 * i];
      im[j] = (x[a + 1] ?? 0) * window[2 * i + 1];
    }
    for (let n = 2; n <= half; n <<= 1) {
      const step = size / n, m = n >> 1;
      for (let k = 0; k < m; k++) {
        const c = cos[k * step], s = sin[k * step];
        for (let i = k; i < half; i += n) {
          const j = i + m, r = re[j] * c - im[j] * s, q = re[j] * s + im[j] * c;
          re[j] = re[i] - r; im[j] = im[i] - q;
          re[i] += r; im[i] += q;
        }
      }
    }
    out[0] = Math.abs(re[0] + im[0]) * gain;
    out[half] = Math.abs(re[0] - im[0]) * gain;
    for (let k = 1; k < half; k++) {
      const j = half - k;
      const er = (re[k] + re[j]) / 2, ei = (im[k] - im[j]) / 2, or = (im[k] + im[j]) / 2, oi = (re[j] - re[k]) / 2;
      out[k] = Math.hypot(er + or * cos[k] - oi * sin[k], ei + or * sin[k] + oi * cos[k]) * gain;
    }
    return out;
  };
}

/** Sommets d'un spectre entre deux cases : [case exacte, amplitude, case exacte, amplitude…]. */
export function peaks(mag, from, to, floor) {
  const out = [];
  for (let k = Math.max(1, from); k < Math.min(mag.length - 1, to); k++) {
    const b = mag[k];
    if (b < floor || b <= mag[k - 1] || b < mag[k + 1]) continue;
    const l = Math.log(mag[k - 1] + 1e-12), m = Math.log(b), r = Math.log(mag[k + 1] + 1e-12), d = (l - r) / (2 * (l - 2 * m + r));
    out.push(k + d, Math.exp(m - (l - r) * d / 4));
  }
  return out;
}

/** Prépare la transformée d'un signal complexe de `size` points, faite sur place : (re, im). En échangeant les deux, on revient au signal. */
export function createFourier(size) {
  const bits = Math.log2(size), swap = Uint32Array.from({ length: size }, (_, i) => { let r = 0; for (let b = 0; b < bits; b++) r |= (i >> b & 1) << (bits - 1 - b); return r; });
  const cos = Float64Array.from({ length: size / 2 }, (_, i) => Math.cos(2 * Math.PI * i / size)), sin = Float64Array.from({ length: size / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / size));
  return (re, im) => {
    for (let i = 0; i < size; i++) { const j = swap[i]; if (j > i) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let n = 2; n <= size; n <<= 1) {
      const step = size / n, m = n >> 1;
      for (let k = 0; k < m; k++) {
        const c = cos[k * step], s = sin[k * step];
        for (let i = k; i < size; i += n) {
          const j = i + m, r = re[j] * c - im[j] * s, q = re[j] * s + im[j] * c;
          re[j] = re[i] - r; im[j] = im[i] - q;
          re[i] += r; im[i] += q;
        }
      }
    }
  };
}
