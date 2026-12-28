// Accords et tonalité.
import { createSpectrum, peaks } from './fft.js';
import { RATE } from './sound.js';

const SIZE = 4096, HOP = 1024;
export const QUALITIES = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10] };
// Profils de Krumhansl et Kessler : la place de chaque degré dans une tonalité.
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** Présence des douze notes entre chaque temps et le suivant : {full, low}, `low` pour les graves seuls. */
export function perBeat(x, grid, shift) {
  const spectrum = createSpectrum(SIZE), mag = new Float32Array(SIZE / 2 + 1), rows = [];
  const from = Math.floor(50 * SIZE / RATE), to = Math.ceil(1800 * SIZE / RATE);
  for (let s = 0; s < x.length; s += HOP) {
    spectrum(x, s - SIZE / 2, mag);
    const full = new Float32Array(12), low = new Float32Array(12);
    let top = 0;
    for (let k = from; k < to; k++) top = Math.max(top, mag[k]);
    if (top > 1e-4) {
      const found = peaks(mag, from, to, top * .02);
      for (let i = 0; i < found.length; i += 2) {
        const midi = 69 + 12 * Math.log2(found[i] * RATE / SIZE / 440) - shift, near = Math.round(midi);
        let w = Math.sqrt(found[i + 1]) * Math.max(0, 1 - 2 * Math.abs(midi - near));
        // Un sommet qui est le double ou le triple d'un autre, plus fort, en est sans doute l'harmonique.
        for (let j = 0; j < i; j += 2) { const r = found[i] / found[j], n = Math.round(r); if (n > 2 && n < 7 && Math.abs(r / n - 1) < .012 && found[j + 1] > found[i + 1]) { w *= .3; break; } }
        const pc = (near % 12 + 12) % 12;
        full[pc] += w * (midi > 76 ? .5 : 1);
        if (midi < 52) low[pc] += w;
      }
    }
    rows.push({ full, low });
  }
  const mean = name => grid.slice(0, -1).map((b, i) => {
    const out = new Float64Array(12), a = Math.max(0, Math.ceil((b + .06) * RATE / HOP)), z = Math.min(rows.length, Math.max(a + 1, Math.ceil(grid[i + 1] * RATE / HOP)));
    for (let r = a; r < z; r++) for (let p = 0; p < 12; p++) out[p] += rows[r][name][p] / (z - a);
    return out;
  });
  return { full: mean('full'), low: mean('low') };
}

/** La basse, un temps à la fois : [{midi, beat, beats}]. L'octave est de convention, entre le mi et le mi bémol au-dessus. */
export function bassLine({ low }) {
  const tops = low.map(v => Math.max(...v)), usual = [...tops].sort((a, b) => a - b)[tops.length >> 1], out = [];
  low.forEach((v, beat) => {
    if (tops[beat] < Math.max(1e-6, .25 * usual)) return;
    const midi = 40 + (v.indexOf(tops[beat]) + 8) % 12, last = out.at(-1);
    if (last && last.midi === midi && last.beat + last.beats === beat) last.beats++; else out.push({ midi, beat, beats: 1 });
  });
  return out;
}

const unit = v => { const n = Math.hypot(...v) + 1e-6; return Array.from(v, a => a / n); };
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

/** À quel point l'harmonie change à chaque temps : les deux temps d'avant comparés aux deux temps d'après. */
export function change({ full, low }) {
  const f = full.map(unit), l = low.map(unit), pair = (v, i) => unit(v[i].map((a, p) => a + (v[i + 1] ?? v[i])[p]));
  return f.map((_, i) => i < 2 ? 0 : 1 - (dot(pair(f, i), pair(f, i - 2)) + dot(pair(l, i), pair(l, i - 2))) / 2);
}

/** Suite d'accords {root, quality, beat, beats} : la plus ressemblante, en évitant de changer au milieu d'une mesure. */
export function chords({ full, low }, first, size) {
  const names = Object.keys(QUALITIES).flatMap(quality => Array.from({ length: 12 }, (_, root) => ({ root, quality })));
  const shapes = names.map(({ root, quality }) => {
    const v = new Array(12).fill(0);
    for (const d of QUALITIES[quality]) v[(root + d) % 12] = d === 10 ? .8 : 1;
    v[root] += .3;
    return unit(v);
  });
  const silent = full.map(v => v.reduce((a, b) => a + b, 0) < .02);
  let cost = names.map(() => 0);
  const back = full.map((v, t) => {
    const f = unit(v), l = unit(low[t]), place = ((t - first) % size + size) % size;
    const toll = place === 0 ? 1.2 : size === 4 && place === 2 ? 2.2 : 4;
    const top = cost.indexOf(Math.max(...cost)), who = cost.map(c => c >= cost[top] - toll ? -1 : top);
    cost = cost.map((c, i) => Math.max(c, cost[top] - toll) + (silent[t] ? 0 : 6 * (dot(f, shapes[i]) + .35 * l[names[i].root] - (names[i].quality === '7' ? .04 : 0))));
    return who;
  });
  let at = cost.indexOf(Math.max(...cost));
  const out = [];
  for (let t = full.length - 1; t >= 0; t--) {
    if (!silent[t]) {
      const next = out[0];
      if (next && next.name === at && next.beat === t + 1) { next.beat = t; next.beats++; } else out.unshift({ ...names[at], name: at, beat: t, beats: 1 });
    }
    if (back[t][at] >= 0) at = back[t][at];
  }
  return out.map(({ name, ...c }) => c);
}

/** Tonalité {tonic, minor, fifths} : ce que jouent la mélodie et les accords, et l'accord où le morceau se pose. */
export function key(notes, found) {
  const tune = new Array(12).fill(0), harmony = new Array(12).fill(0);
  for (const n of notes) tune[n.midi % 12] += Math.min(n.end - n.start, 1.5);
  for (const c of found) for (const d of QUALITIES[c.quality]) harmony[(c.root + d) % 12] += c.beats;
  const sum = v => v.reduce((a, b) => a + b, 0) || 1, a = sum(tune), b = sum(harmony), all = tune.map((v, i) => v / a + harmony[i] / b);
  const beats = sum(found.map(c => c.beats));
  let best = { score: -Infinity, tonic: 0, minor: false };
  for (const minor of [false, true]) for (let tonic = 0; tonic < 12; tonic++) {
    const home = c => c && c.root === tonic && (c.quality === 'm') === minor;
    const score = alike(all, (minor ? MINOR : MAJOR).map((_, i, p) => p[(i - tonic + 12) % 12]))
      + .3 * found.filter(home).reduce((s, c) => s + c.beats, 0) / beats + (home(found.at(-1)) ? .08 : 0) + (home(found[0]) ? .05 : 0);
    if (score > best.score) best = { score, tonic, minor };
  }
  const f = (best.tonic + (best.minor ? 3 : 0)) * 7 % 12;
  return { tonic: best.tonic, minor: best.minor, fifths: f > 6 ? f - 12 : f };
}
function alike(a, b) {
  const m = a.reduce((s, v) => s + v, 0) / 12, n = b.reduce((s, v) => s + v, 0) / 12;
  let ab = 0, aa = 1e-9, bb = 1e-9;
  for (let i = 0; i < 12; i++) { ab += (a[i] - m) * (b[i] - n); aa += (a[i] - m) ** 2; bb += (b[i] - n) ** 2; }
  return ab / Math.sqrt(aa * bb);
}
