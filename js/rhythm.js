// Attaques, temps et mesures.
import { createSpectrum } from './fft.js';
import { FPS, HOP, quantile } from './melody.js';
import { RATE } from './sound.js';

/** Force des attaques, trame par trame : toutes les fréquences, et les graves seuls. */
export function onsets(x) {
  const size = 512, count = Math.floor(x.length / HOP), spectrum = createSpectrum(size), mag = new Float32Array(size / 2 + 1);
  const bands = 32, band = Uint8Array.from(mag, (_, k) => Math.min(bands - 1, Math.floor(bands * Math.log1p(k / 8) / Math.log1p(size / 16))));
  const width = new Float32Array(bands);
  for (const b of band) width[b]++;
  let one = new Float32Array(bands), two = new Float32Array(bands), now = new Float32Array(bands);
  const all = new Float32Array(count), bass = new Float32Array(count);
  for (let t = 0; t < count; t++) {
    spectrum(x, t * HOP - size / 2, mag);
    now.fill(0);
    for (let k = 1; k < mag.length; k++) now[band[k]] += mag[k];
    for (let b = 0; b < bands; b++) {
      if (!width[b]) continue;
      now[b] = Math.log1p(300 * now[b] / width[b]);
      const rise = t > 1 ? Math.max(0, now[b] - two[b]) : 0;
      all[t] += rise;
      if (b < 5) bass[t] += rise;
    }
    [two, one, now] = [one, now, two];
  }
  return { all: scale(all), bass: scale(bass) };
}
function scale(x) {
  const mean = x.reduce((a, b) => a + b, 0) / x.length, dev = Math.sqrt(x.reduce((a, b) => a + (b - mean) ** 2, 0) / x.length) || 1;
  return x.map(v => v / dev);
}

/** Tempo, en temps par minute : l'intervalle auquel les attaques reviennent le plus régulièrement. */
export function tempo(flux) {
  const mean = flux.reduce((a, b) => a + b, 0) / flux.length, x = flux.map(v => v - mean);
  const last = Math.min(x.length - 1, Math.ceil(8 * 60 / 50 * FPS) + 1), like = new Float32Array(last + 2);
  for (let d = 0; d <= last; d++) {
    let sum = 0;
    for (let i = d; i < x.length; i++) sum += x[i] * x[i - d];
    like[d] = sum / (x.length - d);
  }
  const at = d => { const i = Math.floor(d); return i >= last ? 0 : like[i] + (like[i + 1] - like[i]) * (d - i); };
  let best = 0, bpm = 100;
  for (let b = 50; b <= 200; b += .5) {
    const d = 60 * FPS / b, prior = Math.exp(-.5 * (Math.log2(b / 115) / .7) ** 2);
    // Un vrai temps revient aussi tous les deux, quatre et huit temps, et ses moitiés s'entendent.
    const score = (at(d) + at(2 * d) + .5 * at(3 * d) + at(4 * d) + at(8 * d) + .3 * at(d / 2)) * prior;
    if (score > best) { best = score; bpm = b; }
  }
  return bpm;
}

/** Les instants des temps, en secondes (méthode d'Ellis, 2007) : des attaques fortes, à intervalle régulier. */
export function beats(flux, bpm) {
  const period = 60 * FPS / bpm, w = Math.round(period / 8), local = new Float32Array(flux.length);
  for (let i = 0; i < flux.length; i++) for (let d = -w; d <= w; d++) local[i] += (flux[i + d] ?? 0) * Math.exp(-.5 * (d * 32 / period) ** 2);
  const unit = scale(local), total = Float32Array.from(unit), back = new Int32Array(unit.length).fill(-1);
  for (let i = 0; i < unit.length; i++) {
    let best = -Infinity;
    for (let d = Math.round(period / 2); d <= 2 * period && d <= i; d++) {
      const v = total[i - d] - 100 * Math.log(d / period) ** 2;
      if (v > best) { best = v; back[i] = i - d; }
    }
    if (best > 0) total[i] += best; else back[i] = -1;
  }
  let at = Math.max(0, total.length - Math.round(period));
  for (let i = at; i < total.length; i++) if (total[i] > total[at]) at = i;
  const out = [];
  for (; at >= 0; at = back[at]) out.push(at / FPS);
  return out.reverse();
}

/** Prolonge la grille des temps d'un bout à l'autre de l'enregistrement. */
export function cover(found, duration) {
  if (found.length < 4) return Array.from({ length: Math.ceil(duration * 2) + 3 }, (_, i) => i / 2);
  const gaps = found.slice(1).map((b, i) => b - found[i]), out = [...found];
  const first = quantile(gaps.slice(0, 8), .5), last = quantile(gaps.slice(-8), .5);
  while (out[0] > 0) out.unshift(out[0] - first);
  while (out.at(-1) < duration + last) out.push(out.at(-1) + last);
  return out;
}

/**
 * Temps par mesure (3 ou 4) et rang du premier « un ».
 * L'harmonie change, les graves tombent et les longues notes commencent surtout sur le premier temps.
 * `change` et `long` (durée de la note qui commence là) : une valeur par temps.
 */
export function meter(grid, bass, change, long) {
  const hit = change.map((_, i) => { const t = Math.round(grid[i] * FPS); return Math.max(0, ...bass.subarray(Math.max(0, t - 3), t + 4)); });
  const a = scale(Float32Array.from(change)), b = scale(Float32Array.from(hit)), c = scale(Float32Array.from(long));
  const accent = a.map((v, i) => 2 * v + .5 * b[i] + c[i]);
  const mean = accent.reduce((s, v) => s + v, 0) / accent.length;
  let best = { size: 4, first: 0, score: -Infinity };
  for (const size of [4, 3]) for (let first = 0; first < size; first++) {
    let sum = 0, n = 0;
    for (let i = first; i < accent.length; i += size) { sum += accent[i] - mean; n++; }
    // Plus d'essais favorisent la plus grande mesure : on compare à ce que donnerait le hasard.
    const score = sum / Math.sqrt(n || 1) * (size === 4 ? 1.1 : 1);
    if (score > best.score) best = { size, first, score };
  }
  return best;
}
