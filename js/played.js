// Le rythme d'une mélodie jouée librement, sans métronome, écrit en direct : le tempo se déduit des notes elles-mêmes.
// Aucune dépendance au navigateur. Pour un morceau entier, avec accompagnement, voir analyze dans melodia.js.
import { QUARTER } from './figures.js';

const STEP = .03, SLOWEST = 45, FASTEST = 200;
const PERIODS = Array.from({ length: Math.ceil(Math.log(FASTEST / SLOWEST) / STEP) + 1 }, (_, i) => 60 / FASTEST * Math.exp(i * STEP));
const DRIFT = [-3, -2, -1, 0, 1, 2, 3].map(k => [k, .5 * (k * STEP / .045) ** 2]);     // le tempo bouge un peu d'une note à l'autre
// Une durée simple est préférée à une durée compliquée, et une note tombe plus volontiers sur un temps. En divisions d'une noire.
const SPOTS = [[0, 0], [6, .4], [12, .3], [18, .4]];
const LENGTHS = [[6, .6], [12, .3], [18, .6], [24, 0], [36, .7], [48, .3], [60, 2], [72, .8], [84, 2], [96, .8], [120, 2.5], [144, 2], [168, 2.5], [192, 2]];
const S = SPOTS.length, P = PERIODS.length;
const MOVES = SPOTS.map(([s]) => LENGTHS.map(([l, c]) => { const to = SPOTS.findIndex(([t]) => t === (s + l) % QUARTER); return [to, l, c + SPOTS[to][1]]; }));

/**
 * Suit une mélodie à une voix pendant qu'elle se joue. Options :
 * - `tempo` : le tempo attendu, en noires par minute. `sure: true` : il est connu, on s'en écarte peu.
 * - `stop` : silence, en secondes, à partir duquel le joueur s'est arrêté : le compte reprend à la note suivante.
 * - `hush` : le plus court silence, en secondes, qui mérite d'être écrit. Plus court, c'est une respiration.
 *
 * Rend `write(notes)`, à rappeler avec toutes les notes à chaque nouvelle note : [{start, end}], en secondes et dans l'ordre. Seules les
 * nouvelles sont calculées ; `start` et la fin d'une note suivie d'une autre ne doivent plus changer. La réponse,
 * {tempo, notes: [{ticks, rest}]}, donne la durée de chaque note et du silence qui la suit, 24 par noire, comme dans figures.js.
 * Une note déjà écrite peut changer quand la suite éclaire le tempo.
 */
export function followRhythm({ tempo = 90, sure = false, stop = 2, hush = .3 } = {}) {
  const spread = sure ? .08 : .25, back = [];
  // Départ sur un temps, ou en levée.
  let cost = Float64Array.from({ length: P * S }, (_, i) => .5 * (Math.log(PERIODS[Math.floor(i / S)] * tempo / 60) / spread) ** 2 + (i % S ? 1 + SPOTS[i % S][1] : 0));

  /** Une note de plus, `gap` secondes après la précédente. `null` : après un arrêt, on repart sur un temps. */
  function step(gap) {
    const next = new Float64Array(P * S).fill(Infinity), from = new Int16Array(P * S), took = new Int16Array(P * S), loose = .025 + .07 * gap;
    for (let p = 0; p < P; p++) for (let s = 0; s < S; s++) {
      let best = Infinity, at = 0;
      if (gap === null) {
        if (cost[p * S + s] < next[p * S]) { next[p * S] = cost[p * S + s]; from[p * S] = p * S + s; }
        continue;
      }
      for (const [k, c] of DRIFT) if (p + k >= 0 && p + k < P && cost[(p + k) * S + s] + c < best) { at = (p + k) * S + s; best = cost[at] + c; }
      for (const [to, length, c] of MOVES[s]) {
        const all = best + c + Math.min(12, .5 * ((gap - length / QUARTER * PERIODS[p]) / loose) ** 2), i = p * S + to;
        if (all < next[i]) { next[i] = all; from[i] = at; took[i] = length; }
      }
    }
    back.push([from, took]); cost = next;
  }

  return function write(notes) {
    if (!notes.length) return { tempo: Math.round(tempo), notes: [] };
    while (back.length < notes.length - 1) { const a = notes[back.length], b = notes[back.length + 1]; step(b.start - a.end > stop ? null : b.start - a.start); }
    const ticks = [], beats = [];
    let i = cost.reduce((best, c, j) => c < cost[best] ? j : best, 0);
    beats[back.length] = PERIODS[Math.floor(i / S)];
    for (let n = back.length - 1; n >= 0; n--) { const [from, took] = back[n]; ticks[n] = took[i]; i = from[i]; beats[n] = PERIODS[Math.floor(i / S)]; }
    const half = QUARTER / 2, middle = beats.toSorted((a, b) => a - b)[beats.length >> 1];
    return {
      tempo: Math.round(60 / middle),
      notes: notes.map((n, i) => {
        const whole = ticks[i], sung = (n.end - n.start) / beats[i];
        // Sans note derrière elle, une note dure ce que dure le son, au temps près.
        if (!whole) return { ticks: sung < .7 ? half : QUARTER * Math.min(8, Math.round(sung + .15)), rest: 0 };
        const quiet = notes[i + 1].start - n.end, rest = Math.min(whole - half, Math.floor(quiet / beats[i] * 2 + .3) * half);
        return quiet >= hush && rest >= half ? { ticks: whole - rest, rest } : { ticks: whole, rest: 0 };
      })
    };
  };
}
