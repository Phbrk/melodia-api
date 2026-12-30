// Une voix ou un solo par-dessus une musique qui tourne en boucle : ce qui revient à chaque tour est la musique, le reste s'efface.
// Principe publié sous le nom de REPET (Rafii et Pardo, 2013) : la médiane des tours. Du calcul, pas d'IA.
import { createFourier } from './fft.js';
import { quantile } from './melody.js';
import { RATE } from './sound.js';

const SIZE = 2048, HOP = 512, HALF = SIZE / 2 + 1, BANDS = 64, TURNS = 9;
const SHORTEST = 1.5, LONGEST = 30;                          // durée d'un tour, en secondes

/** La durée d'un tour, en trames, et sa force : de combien le son ressemble à lui-même un tour plus tard. */
function period(mags, count) {
  // Le spectre en bandes d'un tiers de ton environ, centré : seul compte ce qui change.
  const band = Int16Array.from({ length: HALF }, (_, k) => { const hz = k * RATE / SIZE; return hz < 60 ? -1 : Math.min(BANDS - 1, Math.floor(BANDS * Math.log2(hz / 60) / Math.log2(RATE / 2 / 60))); });
  const look = new Float32Array(count * BANDS), mean = new Float32Array(BANDS);
  for (let t = 0; t < count; t++) {
    for (let k = 0; k < HALF; k++) if (band[k] >= 0) look[t * BANDS + band[k]] += mags[t * HALF + k];
    for (let b = 0; b < BANDS; b++) mean[b] += (look[t * BANDS + b] = Math.log1p(100 * look[t * BANDS + b])) / count;
  }
  for (let t = 0; t < count; t++) {
    let sum = 1e-6;
    for (let b = 0; b < BANDS; b++) sum += (look[t * BANDS + b] -= mean[b]) ** 2;
    for (let b = 0; b < BANDS; b++) look[t * BANDS + b] /= Math.sqrt(sum);
  }
  const from = Math.round(SHORTEST * RATE / HOP), to = Math.floor(Math.min(LONGEST * RATE / HOP, count / 3)), like = [], pace = Math.ceil(count / 4000);
  for (let d = from; d <= to; d++) {
    let sum = 0, n = 0;
    for (let t = d; t < count; t += pace, n++) for (let b = 0, i = t * BANDS, j = (t - d) * BANDS; b < BANDS; b++) sum += look[i + b] * look[j + b];
    like.push(sum / n);
  }
  if (!like.length) return null;
  const top = Math.max(...like);
  return { turn: from + like.indexOf(top), force: top - quantile(like, .5) };
}

/** Rend {seconds, force, sound} : `sound` est le son réduit à ce qui revient à chaque tour. Null si rien ne tourne en boucle. */
export function loop(x, least = .2) {
  const count = Math.floor(x.length / HOP) + 1, fourier = createFourier(SIZE), mags = new Float32Array(count * HALF);
  const window = Float32Array.from({ length: SIZE }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / SIZE)), re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  const read = t => {
    for (let i = 0; i < SIZE; i++) { re[i] = (x[t * HOP - SIZE / 2 + i] ?? 0) * window[i]; im[i] = 0; }
    fourier(re, im);
  };
  for (let t = 0; t < count; t++) { read(t); for (let k = 0; k < HALF; k++) mags[t * HALF + k] = Math.hypot(re[k], im[k]); }
  const found = period(mags, count);
  if (!found || found.force < least) return null;
  const { turn, force } = found, sound = new Float32Array(x.length), others = [];
  for (let t = 0; t < count; t++) {
    // Les tours les plus proches : la musique peut changer au fil du morceau.
    const laps = Math.floor((count - 1 - t % turn) / turn) + 1, here = Math.floor(t / turn), first = Math.max(0, Math.min(here - (TURNS >> 1), laps - TURNS));
    const same = Array.from({ length: Math.min(TURNS, laps) }, (_, i) => (t % turn + (first + i) * turn) * HALF);
    read(t);
    for (let k = 0; k < HALF; k++) {
      others.length = 0;
      for (const s of same) others.push(mags[s + k]);
      others.sort((a, b) => a - b);
      const usual = others[Math.floor((others.length - 1) * .4)], keep = Math.min(1, usual / (mags[t * HALF + k] + 1e-9)) ** 2;
      re[k] *= keep; im[k] *= keep;
      if (k && k < SIZE / 2) { re[SIZE - k] = re[k]; im[SIZE - k] = -im[k]; }
    }
    fourier(im, re);                                         // parties échangées : c'est la transformée inverse
    for (let i = 0; i < SIZE; i++) { const at = t * HOP - SIZE / 2 + i; if (at >= 0 && at < x.length) sound[at] += re[i] * window[i] / (SIZE * 1.5); }
  }
  return { seconds: turn * HOP / RATE, force, sound: alone(x, sound) };
}

/** Là où la voix est seule, il ne reste qu'une ombre : on met un silence. Une seconde de chaque côté pour en juger. */
function alone(x, music) {
  const step = RATE / 5 | 0, n = Math.ceil(x.length / step), all = new Float64Array(n), kept = new Float64Array(n);
  for (let i = 0; i < x.length; i++) { const b = i / step | 0; all[b] += x[i] ** 2; kept[b] += music[i] ** 2; }
  const near = (list, b) => list.subarray(Math.max(0, b - 5), b + 6).reduce((s, v) => s + v, 0);
  const quiet = Array.from(all, (_, b) => near(kept, b) < .125 * near(all, b));
  return music.map((v, i) => quiet[i / step | 0] ? 0 : v);
}
