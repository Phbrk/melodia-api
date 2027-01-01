// La mélodie : la hauteur dominante à chaque instant, puis des notes. Du calcul, pas d'IA.
//
// 1. Les sommets du spectre votent pour les hauteurs dont ils peuvent être un harmonique.
// 2. Parmi les hauteurs les plus soutenues, on suit le chemin le plus régulier : c'est la mélodie.
// 3. Ce chemin est découpé en notes tenues, sans se laisser prendre au vibrato ni aux glissades.
import { createSpectrum, peaks } from './fft.js';
import { RATE } from './sound.js';

export const HOP = 128, FPS = RATE / HOP;                    // une trame toutes les 11,6 ms
const FINE = 5, HARMONICS = 17, FADE = .86, KEPT = 8;        // cinq cases par demi-ton, huit hauteurs gardées par trame
const LOW = 45, HIGH = 93, SIZE = 2048, SPAN = 1500;         // du la1 au la5, 0,14 s de son à la fois
const BINS = (HIGH - LOW) * FINE + 1;

const midiOf = hz => 69 + 12 * Math.log2(hz / 440);
export const hzOf = midi => 440 * 2 ** ((midi - 69) / 12);

/**
 * Les hauteurs plausibles de chaque trame : {pitch, force}, `KEPT` par trame, et le volume de la trame.
 * `pure` : l'avantage donné au son le plus fort au-dessus des graves. Sans lui, un synthé très pur, sans harmoniques, perd face aux accords.
 */
export function candidates(x, { pure = 0 } = {}) {
  const count = Math.floor(x.length / HOP), spectrum = createSpectrum(SIZE, SPAN), mag = new Float32Array(SIZE / 2 + 1);
  const pitch = new Float32Array(count * KEPT), force = new Float32Array(count * KEPT), loud = new Float32Array(count);
  const vote = new Float32Array(BINS + 2 * FINE), shape = Array.from({ length: 2 * FINE + 1 }, (_, i) => Math.cos((i - FINE) / FINE * Math.PI / 2) ** 2);
  const shift = Array.from({ length: HARMONICS }, (_, h) => 12 * Math.log2(h + 1)), fade = shift.map((_, h) => FADE ** h * (h % 2 ? .7 : 1));   // les harmoniques pairs sont aussi ceux de l'octave du dessus
  const from = Math.floor(hzOf(LOW - 1) * SIZE / RATE), to = Math.ceil(5000 * SIZE / RATE);
  for (let t = 0; t < count; t++) {
    spectrum(x, t * HOP - SIZE / 2, mag);
    let top = 0;
    for (let k = from; k < to; k++) top = Math.max(top, mag[k]);
    loud[t] = top;
    if (top < 1e-4) continue;
    vote.fill(0);
    const found = peaks(mag, from, to, top * .0025);
    let clear = 1e-9;
    if (pure) for (let i = 0; i < found.length; i += 2) if (found[i] * RATE / SIZE > 250) clear = Math.max(clear, found[i + 1]);
    for (let i = 0; i < found.length; i += 2) {
      const midi = midiOf(found[i] * RATE / SIZE), weight = (found[i + 1] / top) ** .52;
      for (let h = 0; h < HARMONICS; h++) {
        const at = (midi - shift[h] - LOW) * FINE + FINE, near = Math.round(at);
        if (near < FINE) break;
        if (near > BINS + FINE - 1) continue;
        const w = weight * fade[h] + (h ? 0 : pure * Math.min(1, found[i + 1] / clear));
        for (let d = -FINE; d <= FINE; d++) vote[near + d] += w * shape[d + FINE];
      }
    }
    // Les sommets des votes, du plus fort au moins fort.
    const tops = [];
    for (let b = FINE; b < BINS + FINE; b++) if (vote[b] > .3 && vote[b] >= vote[b - 1] && vote[b] > vote[b + 1]) tops.push(b);
    tops.sort((a, b) => vote[b] - vote[a]);
    for (let i = 0; i < Math.min(KEPT, tops.length); i++) {
      const b = tops[i], l = vote[b - 1], m = vote[b], r = vote[b + 1], d = l - 2 * m + r ? (l - r) / (2 * (l - 2 * m + r)) : 0;
      pitch[t * KEPT + i] = LOW + (b - FINE + d) / FINE;
      force[t * KEPT + i] = m;
    }
  }
  // Même échelle pour tous les morceaux : la hauteur la plus soutenue vaut d'ordinaire 3,2.
  const usual = quantile(force.filter((f, i) => i % KEPT === 0 && f), .5) || 1;
  return { count, pitch, force: force.map(f => f * 3.2 / usual), loud };
}

/**
 * Le chemin le plus probable : {pitch, sure} par trame ; `sure` vaut 0 quand la mélodie se tait.
 * Un premier passage donne le registre du morceau, un second s'y tient.
 * `high` : la préférence pour l'aigu. Forte, elle suit la voix du dessus ; négative, celle du dessous.
 */
export function lead(found, tune = {}) {
  const line = follow(found, tune, null), heard = [];
  for (let t = 0; t < found.count; t += 4) if (line.sure[t]) heard.push(line.pitch[t]);
  return heard.length ? follow(found, tune, [quantile(heard, .5), quantile(heard, .9)]) : line;
}

function follow({ count, pitch, force, loud }, tune, register) {
  const { silence = 1.4, leave = 2.8, jump = .33, high = .03, near = .046, slack = 2.8 } = tune;
  const usual = quantile(loud, .8) || 1;
  const N = KEPT + 1, back = new Uint8Array(count * N), cost = new Float64Array(N), next = new Float64Array(N);
  const worth = (t, i) => {
    const f = force[t * KEPT + i];
    if (!f) return -1e9;
    const p = pitch[t * KEPT + i];
    // La mélodie est rarement dans les graves, et souvent au-dessus de l'accompagnement.
    return f + high * (Math.min(p, 79) - 60) - .08 * Math.max(0, p - 84) - .06 * Math.max(0, 55 - p)
      - (register ? near * (Math.max(0, register[0] - slack - p) + Math.max(0, p - register[1] - slack)) : 0);
  };
  for (let t = 0; t < count; t++) {
    const quiet = silence + Math.max(0, -Math.log10(loud[t] / usual + 1e-6) - .7) * 2;
    for (let i = 0; i < N; i++) {
      let best = -Infinity, who = 0;
      for (let j = 0; j < N; j++) {
        let v = cost[j];
        if ((i === KEPT) !== (j === KEPT)) v -= leave;
        else if (i !== KEPT && t) {
          const d = Math.abs(pitch[t * KEPT + i] - pitch[(t - 1) * KEPT + j]);
          v -= d < .35 ? 0 : jump * Math.min(d, 2) * 3 + .06 * Math.max(0, d - 2);
        }
        if (v > best) { best = v; who = j; }
      }
      next[i] = best + (i === KEPT ? quiet : worth(t, i));
      back[t * N + i] = who;
    }
    const top = Math.max(...next);
    for (let i = 0; i < N; i++) cost[i] = next[i] - top;
  }
  const out = { pitch: new Float32Array(count), sure: new Float32Array(count) };
  let at = cost.indexOf(Math.max(...cost));
  for (let t = count - 1; t >= 0; t--) {
    if (at < KEPT) {
      let all = 0;
      for (let i = 0; i < KEPT; i++) all = Math.max(all, force[t * KEPT + i]);
      out.pitch[t] = pitch[t * KEPT + at];
      out.sure[t] = Math.max(.01, force[t * KEPT + at] / all);
    }
    at = back[t * N + at];
  }
  return out;
}

export function quantile(list, q) {
  const s = Float64Array.from(list).sort();
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0;
}

/** Écart du morceau avec le la 440, en demi-tons, entre -0,5 et 0,5. Seules les hauteurs stables comptent. */
export function tuning({ pitch, sure }) {
  let re = 0, im = 0;
  for (let t = 3; t < pitch.length - 3; t++) {
    if (!sure[t - 3] || !sure[t + 3] || Math.abs(pitch[t + 3] - pitch[t - 3]) > .15) continue;
    re += Math.cos(2 * Math.PI * pitch[t]) * sure[t];
    im += Math.sin(2 * Math.PI * pitch[t]) * sure[t];
  }
  return re || im ? Math.atan2(im, re) / (2 * Math.PI) : 0;
}

/** Algorithme de Goertzel : l'énergie d'une seule fréquence, dans la fenêtre qui commence à l'échantillon `from`. */
function energy(x, from, window, hz) {
  const c = 2 * Math.cos(2 * Math.PI * hz / RATE);
  let a = 0, b = 0;
  for (let i = 0; i < window.length; i++) { const v = (x[from + i] ?? 0) * window[i] + c * a - b; b = a; a = v; }
  return Math.max(0, a * a + b * b - c * a * b);
}
const hann = size => Float32Array.from({ length: size }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / size));

/**
 * Trame par trame, le volume de la note suivie, en décibels, et de combien ses harmoniques viennent de monter.
 * La fenêtre est courte : une note rejouée fait remonter tous ses harmoniques d'un coup, même si la précédente résonne encore.
 */
function strength(x, line) {
  const H = 8, window = hann(512), count = line.pitch.length, each = new Float32Array(count * H).fill(-120);
  const volume = new Float32Array(count).fill(-120), rise = new Float32Array(count);
  for (let t = 0; t < count; t++) {
    if (!line.sure[t]) continue;
    let power = 0;
    for (let h = 0; h < H; h++) {
      const hz = (h + 1) * hzOf(line.pitch[t]);
      if (hz > 5200) break;
      const e = energy(x, t * HOP - 256, window, hz);
      if (h < 4) power += e;
      each[t * H + h] = 10 * Math.log10(e + 1e-12);
    }
    volume[t] = 10 * Math.log10(power + 1e-12);
  }
  for (let t = 4; t < count - 4; t++) {
    const now = each.subarray((t + 3) * H, (t + 4) * H), top = Math.max(...now);
    let sum = 0, n = 0;
    // Un harmonique 40 dB sous le plus fort ne s'entend pas : il ne compte pas.
    for (let h = 0; h < H; h++) if (now[h] >= top - 40) { sum += Math.max(0, Math.min(20, now[h] - Math.max(each[(t - 2) * H + h], top - 45))); n++; }
    rise[t] = sum / n;
  }
  return { volume, rise };
}

/** Le demi-ton tenu à chaque trame : changer de note coûte `change`, donc un vibrato n'en change pas. */
function settle(pitch, sure, shift, change = 7.5) {
  const low = LOW - 1, N = HIGH - LOW + 3, T = pitch.length, back = new Uint8Array(T * N), cost = new Float64Array(N);
  for (let t = 0; t < T; t++) {
    let top = 0;
    for (let k = 1; k < N; k++) if (cost[k] > cost[top]) top = k;
    const move = cost[top] - change;
    for (let k = 0; k < N; k++) {
      const stay = cost[k] >= move, d = pitch[t] - shift - low - k;
      back[t * N + k] = stay ? k : top;
      cost[k] = (stay ? cost[k] : move) - (sure[t] ? Math.min(2 * d * d, 3) : 0);
    }
  }
  const out = new Uint8Array(T);
  let at = cost.indexOf(Math.max(...cost));
  for (let t = T - 1; t >= 0; t--) { out[t] = low + at; at = back[t * N + at]; }
  return out;
}

/** Les notes : {midi, start, end, sure, volume}, en secondes. `attacks` : force des attaques par trame. `struck` : la remontée, en décibels, qui fait une note rejouée. */
export function toNotes(x, line, shift, attacks, struck = 9) {
  const { pitch } = line, sure = Float32Array.from(line.sure), T = pitch.length;
  // Un trou d'un vingtième de seconde n'est pas un silence.
  for (let t = 1, last = 0; t < T; t++) if (line.sure[t]) {
    if (t - last > 1 && t - last < 6 && line.sure[last]) for (let i = last + 1; i < t; i++) { sure[i] = .01; pitch[i] = pitch[last]; }
    last = t;
  }
  const held = settle(pitch, sure, shift), { volume, rise } = strength(x, { pitch, sure });
  const spans = [];
  for (let t = 0, start = 0; t <= T; t++) {
    if (t < T && t > start && !!sure[t] === !!sure[start] && held[t] === held[start] && !replayed(t, start)) continue;
    if (t > start && sure[start]) spans.push({ midi: held[start], a: start, b: t });
    start = t;
  }
  // Même hauteur, mais une attaque et tous les harmoniques qui remontent : la note est rejouée.
  function replayed(t, start) {
    if (t - start < 8 || t + 8 > T || rise[t] < struck || rise[t] <= rise[t + 1]) return false;
    return rise[t] === Math.max(...rise.subarray(t - 3, t + 4)) && Math.max(...attacks.subarray(t - 1, t + 6)) > 1.3;
  }
  // Trop court pour être une note : une attaque prise par en dessous, donc le début de la suivante.
  const out = [];
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i], next = spans[i + 1], last = out.at(-1);
    if (s.b - s.a < 8) {
      if (next && next.a - s.b < 2) next.a = s.a;
      else if (last && s.a - last.b < 2) last.b = s.b;
      continue;
    }
    out.push(s);
  }
  lower(x, out, shift);
  return out.map(({ midi, a, b }) => {
    let sum = 0;
    for (let t = a; t < b; t++) sum += line.sure[t];
    return { midi, start: a / FPS, end: b / FPS, sure: sum / (b - a), volume: quantile(volume.subarray(a, b), .7) };
  });
}

/**
 * Descend d'une octave les notes entendues trop haut : on y trouve les harmoniques impairs de l'octave du dessous,
 * qu'elles ne peuvent pas produire. Il en faut moins si la note est loin de ses voisines.
 */
function lower(x, spans, shift) {
  const window = hann(1024), before = spans.map(s => s.midi), loud = (from, hz) => hz > 5300 ? 0 : energy(x, from, window, hz) ** .25;
  spans.forEach((s, i) => {
    if (s.midi - 12 < LOW) return;
    const hz = hzOf(s.midi + shift);
    let odd = 0, own = 0;
    for (const late of [2, 8]) {
      const from = Math.min(s.a + late, s.b - 4) * HOP;
      odd += loud(from, hz * .5) + loud(from, hz * 1.5) + .7 * loud(from, hz * 2.5);
      own += loud(from, hz) + loud(from, hz * 2) + .7 * loud(from, hz * 3);
    }
    const near = [...before.slice(Math.max(0, i - 4), i), ...before.slice(i + 1, i + 5)], middle = near.length ? quantile(near, .5) : s.midi;
    const closer = Math.max(-12, Math.min(12, Math.abs(s.midi - middle) - Math.abs(s.midi - 12 - middle))) / 12;
    if (odd / (own + 1e-9) + .5 * closer > .95) s.midi -= 12;
  });
}

/**
 * La ligne suivie est-elle une voix qui parle ou qui rappe ? Sa hauteur tient rarement en place, et glisse souvent sans s'arrêter.
 * Un chant tient ses notes, et un instrument rapide saute d'une note à l'autre sans glisser.
 */
export function spoken({ pitch, sure }) {
  let all = 0, still = 0, slides = 0;
  for (let t = 8; t < pitch.length - 8; t++) {
    if (!sure[t]) continue;
    all++;
    let low = Infinity, high = -Infinity;
    for (let i = t - 8; i <= t + 8; i++) if (sure[i]) { low = Math.min(low, pitch[i]); high = Math.max(high, pitch[i]); }
    if (high - low < .6) still++;
    const a = pitch[t] - pitch[t - 6], b = pitch[t + 6] - pitch[t];
    if (sure[t - 6] && sure[t + 6] && Math.abs(a) > .25 && Math.abs(b) > .25 && a * b > 0 && Math.abs(a + b) < 5) slides++;
  }
  return still < .42 * all && slides > .08 * all;
}

/** Quand la musique tourne en boucle (`turn` trames par tour), chaque instant prend la hauteur que la plupart des tours y entendent. */
export function agree({ pitch, sure }, turn, shift) {
  const out = { pitch: pitch.slice(), sure };
  for (let t = 0; t < pitch.length; t++) {
    if (!sure[t]) continue;
    const votes = new Map();
    for (let i = t - 4 * turn; i <= t + 4 * turn; i += turn) if (sure[i]) { const k = Math.round(pitch[i] - shift); votes.set(k, (votes.get(k) ?? 0) + sure[i]); }
    out.pitch[t] = [...votes].reduce((a, b) => b[1] > a[1] ? b : a)[0] + shift;
  }
  return out;
}

/** Retire ce qui n'est pas la mélodie : les notes bien plus faibles que celles d'à côté, ou un peu plus faibles et bien plus graves. */
export function clean(notes, { faint = 8.64, dim = 2.83 } = {}) {
  if (notes.length < 6) return notes;
  const all = quantile(notes.map(n => n.volume), .5), middle = quantile(notes.map(n => n.midi), .5);
  const kept = notes.filter(n => {
    // Une intro douce se compare à elle-même, pas au refrain ; mais un presque silence reste un silence.
    const near = notes.filter(o => Math.abs(o.start - n.start) < 8).map(o => o.volume), usual = near.length > 3 ? Math.max(all - 10, quantile(near, .5)) : all;
    return n.volume > usual - faint && !(n.volume < usual - dim && n.midi < middle - 5);
  });
  // Une note seule à une octave de ses voisines : l'erreur classique du suivi de hauteur.
  return kept.map((n, i) => {
    const near = [...kept.slice(Math.max(0, i - 4), i), ...kept.slice(i + 1, i + 5)].map(o => o.midi);
    if (near.length < 4) return n;
    const m = quantile(near, .5);
    for (const d of [-12, 12]) if (Math.abs(n.midi - m) > 9 && Math.abs(n.midi + d - m) <= 5) return { ...n, midi: n.midi + d };
    return n;
  });
}
