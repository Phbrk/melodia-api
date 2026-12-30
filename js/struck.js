// Le piano dans les graves : ses notes résonnent longtemps, et leur octave du dessus sonne aussi fort qu'elles.
// Suivre la hauteur dominante s'y perd. On écoute plutôt ce qui naît à chaque demi-temps : l'énergie juste après, moins l'énergie juste avant.
// Une note qui résonne encore ne compte plus, et chaque note frappée apparaît avec ses harmoniques.
import { createSpectrum } from './fft.js';
import { FPS, HOP, hzOf, quantile } from './melody.js';
import { RATE } from './sound.js';

const LOW = 43, N = 46, SIZE = 4096, SPAN = 2400;            // les demi-tons écoutés, du sol1 au mi5, et 0,22 s de son à la fois
const TUNE = 6;                                              // les six premiers sont pour la main gauche
const STEP = 2 * HOP, PER_SECOND = RATE / STEP, GAP = Math.round(SPAN / 2 / STEP) + 2;
const LONG = 14, EVERY = 4;                                  // on juge des passages de 14 s, tous les 4 s

/**
 * Récrit les passages de piano graves. Partout ailleurs, `notes` ne change pas.
 * `line` : la ligne suivie par `lead` ; `grid` : les temps, en secondes.
 */
export function restrike(x, notes, line, shift, grid) {
  const end = x.length / RATE, spans = [];
  for (let from = 0; from < Math.max(1, end - 10); from += EVERY) {
    const to = Math.min(end, from + LONG);
    if (!steady(line, from, to) || !ringing(strikes(x, shift, grid, from, to))) continue;
    const last = spans.at(-1);
    if (last && from <= last.to) last.to = to; else spans.push({ from, to });
  }
  const usual = quantile(notes.map(n => n.volume), .5);
  for (const { from, to } of spans) {
    const played = tune(strikes(x, shift, grid, from, to), to);
    if (!played.length) continue;
    const start = from ? played[0].start : 0, level = usual - quantile(played.map(n => n.volume), .5);   // même échelle que les autres notes
    notes = [
      ...notes.filter(n => n.start < start).map(n => ({ ...n, end: Math.min(n.end, start) })),
      ...played.map(n => ({ ...n, volume: n.volume + level })),
      ...notes.filter(n => n.start >= to),
    ];
  }
  return notes;
}

/** Des hauteurs fixes, comme sur un clavier : une voix, un vent, un archet ou une corde tirée glissent. */
function steady({ pitch, sure }, from, to) {
  const slides = [];
  for (let t = Math.round(from * FPS) + 3; t < Math.min(pitch.length - 3, to * FPS); t++) if (sure[t] && sure[t - 3] && sure[t + 3]) slides.push(Math.abs(pitch[t + 3] - pitch[t - 3]));
  return slides.length > FPS && quantile(slides, .75) < .08;
}

/** Ce qui naît à chaque demi-temps : {time, born, after, top}, l'énergie gagnée (1 pour la plus forte) et l'énergie présente, demi-ton par demi-ton. */
function strikes(x, shift, grid, from, to) {
  const spectrum = createSpectrum(SIZE, SPAN), mag = new Float32Array(SIZE / 2 + 1), known = new Map(), hits = [];
  const bins = Array.from({ length: N }, (_, n) => [-.35, 0, .35].map(d => hzOf(LOW + n + shift + d) * SIZE / RATE));
  const at = t => {
    if (!known.has(t)) {
      spectrum(x, t * STEP - SIZE / 2, mag);
      known.set(t, bins.map(([a, b, c]) => {
        const k = Math.floor(b);
        let top = mag[k] * (1 - b + k) + mag[k + 1] * (b - k);
        for (let i = Math.ceil(a); i <= c; i++) top = Math.max(top, mag[i]);
        return top;
      }));
    }
    return known.get(t);
  };
  const half = grid.slice(1).flatMap((b, i) => [grid[i], (grid[i] + b) / 2]).filter(t => t >= from - .1 && t < to);
  for (const time of half) {
    const near = Math.round(time * PER_SECOND);
    let best = null;
    for (let t = Math.max(GAP, near - 1); t <= near + 1; t++) {
      const before = at(t - GAP), after = at(t + GAP), born = after.map((v, n) => Math.max(0, v - before[n])), sum = born.slice(8).reduce((a, b) => a + b, 0);
      if (!best || sum > best.sum) best = { time: t / PER_SECOND, born, after, sum, top: Math.max(...born.slice(8)) };
    }
    if (best) hits.push(best);
  }
  // Presque rien ne naît : personne n'a frappé.
  return hits.filter(h => h.top > .2 * quantile(hits.filter(o => Math.abs(o.time - h.time) < 8).map(o => o.top), .8)).map(h => ({ ...h, born: h.born.map(v => v / h.top) }));
}

/** La note de chaque frappe : celle qui naît avec le plus d'harmoniques, sans grand saut inutile. */
function choose(hits) {
  let cost = new Float64Array(N);
  const back = hits.map(({ born }, i) => {
    const who = new Uint8Array(N), next = new Float64Array(N), of = n => born[n] ?? 0;
    for (let n = 0; n < N; n++) {
      let best = -Infinity;
      for (let m = 0; m < N; m++) {
        const v = cost[m] - (i ? .015 * Math.max(0, Math.abs(n - m) - 5) : 0);
        if (v > best) { best = v; who[n] = m; }
      }
      next[n] = best + (n < TUNE ? -9 : born[n] + .7 * of(n + 12) + .4 * of(n + 19) + .3 * of(n + 24) - (born[n] < .25 ? 1 : 0) + .02 * Math.min(n, 36));
    }
    cost = next;
    return who;
  });
  const out = new Array(hits.length);
  let n = cost.indexOf(Math.max(...cost));
  for (let i = hits.length - 1; i >= 0; i--) { out[i] = n; n = back[i][n]; }
  // L'octave du dessous naît aussi, ou bien elle sonne et n'est pas la note d'avant : c'était elle, la vraie note.
  out.forEach((n, i) => {
    const { born, after } = hits[i], low = n - 12, last = out[i - 1];
    if (low < TUNE) return;
    if (born[low] > .25 * born[n] || (i && after[low] > .3 * after[n] && low !== last && Math.abs(low - last) < Math.abs(n - last))) out[i] = low;
  });
  return out;
}

/**
 * Est-ce bien ce piano-là ? Souvent, une note naît avec une octave aussi forte qu'elle et des harmoniques impairs bien plus faibles.
 * Et la note d'avant résonne encore quand la suivante est frappée, alors qu'un instrument à vent la quitte.
 */
function ringing(hits) {
  const chosen = choose(hits), usual = quantile(hits.map(h => h.top), .8), left = [];
  let all = 0, both = 0;
  hits.forEach(({ born, after, top, time }, i) => {
    const n = chosen[i], of = k => after[k] ?? 0, last = hits[i - 1], m = chosen[i - 1];
    if (last && time - last.time < 1.5 && ![0, 12, 19, 24].includes(Math.abs(n - m))) left.push(after[m] / (last.after[m] + 1e-9));
    if (top <= .35 * usual) return;
    all++;
    if (Math.min(born[n], born[n + 12] ?? 0) > .3 && Math.min(of(n), of(n + 12)) > 1.4 * Math.max(of(n + 19), of(n + 28), of(n + 7))) both++;
  });
  return both >= .4 * Math.max(8, all) && left.length > 3 && quantile(left, .25) > .23;
}

function tune(hits, end) {
  const chosen = choose(hits);
  return hits.flatMap(({ born, after, time }, i) => {
    const n = chosen[i], sure = Math.max(born[n], born[n + 12] ?? 0);   // la vraie note peut naître moins fort que son octave
    return sure < .3 ? [] : [{ midi: LOW + n, start: time, sure, volume: 20 * Math.log10(Math.max(after[n], after[n + 12] ?? 0) + 1e-9) }];
  }).map((n, i, all) => ({ ...n, end: Math.min(all[i + 1]?.start ?? end, n.start + 2.5) }));
}
