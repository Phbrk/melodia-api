// Les durées écrites : figures, mesures, armure. Aucune dépendance au navigateur.
import { signature, spell } from './score.js';

export const QUARTER = 24;                                     // divisions d'une noire : jusqu'à la triple croche et au triolet de doubles
export const METERS = ['4/4', '3/4', '2/4', '6/8', '9/8', '12/8', '2/2', '5/4'];

/** Figures, de la plus longue à la plus courte : {ticks, type, dots, triplet}. */
export const FIGURES = [
  [96, 'whole'], [72, 'half', 1], [48, 'half'], [36, 'quarter', 1], [32, 'half', 0, 1], [24, 'quarter'], [18, 'eighth', 1], [16, 'quarter', 0, 1],
  [12, 'eighth'], [9, '16th', 1], [8, 'eighth', 0, 1], [6, '16th'], [4, '16th', 0, 1], [3, '32nd'],
].map(([ticks, type, dots = 0, triplet = 0]) => ({ ticks, type, dots, triplet: !!triplet }));

const NAMES = {
  fr: { whole: 'ronde', half: 'blanche', quarter: 'noire', eighth: 'croche', '16th': 'double croche', '32nd': 'triple croche', dots: ' pointée', triplet: ' en triolet' },
  en: { whole: 'whole', half: 'half', quarter: 'quarter', eighth: 'eighth', '16th': 'sixteenth', '32nd': 'thirty-second', dots: ', dotted', triplet: ' triplet' },
};
export const figureName = ({ type, dots, triplet }, lang = 'fr') => NAMES[lang][type] + (dots ? NAMES[lang].dots : '') + (triplet ? NAMES[lang].triplet : '');

/** Longueur d'une mesure « 3/4 », en divisions. */
export const barTicks = meter => { const [n, d] = meter.split('/').map(Number); return n * 4 * QUARTER / d; };

/** Une durée en figures, liées entre elles s'il en faut plusieurs. */
export function figuresOf(ticks) {
  const out = [];
  while (ticks >= 3) {
    const f = FIGURES.find(f => f.ticks === ticks) ?? FIGURES.find(f => f.ticks <= ticks && !f.triplet);
    out.push(f);
    ticks -= f.ticks;
  }
  return out.length ? out : [FIGURES.at(-1)];
}

/**
 * Range une suite de notes en mesures : [{items, ticks, at, wrong}], chaque item valant {index, figure, first, tied}.
 * `list` : {ticks, bar, line, title} par note ou silence. `bar` : une barre de mesure est écrite devant. `line` : une ligne de texte
 * commence ici. `title` : une partie commence ici, la mesure d'avant se ferme.
 * Sans aucune barre écrite, elles tombent d'elles-mêmes, et une note qui les dépasse est coupée en deux, liée.
 * `first` : début de la note ; `tied` : liée à la figure suivante ; `at` : place du début, dans une mesure pleine (une levée la prend en cours) ;
 * `wrong` : les durées de la mesure ne tombent pas juste.
 */
export function cutBars(list, meter) {
  const size = barTicks(meter), barred = list.some(n => n.bar), bars = [];
  let now = [], sum = 0;
  const close = end => { if (now.length) bars.push({ parts: now, ticks: sum, end }); now = []; sum = 0; };
  // Longueur de ce qui suit, jusqu'à la prochaine barre ou la prochaine ligne.
  const ahead = i => { let total = list[i].ticks; while (++i < list.length && !list[i].bar && !list[i].line) total += list[i].ticks; return total; };
  list.forEach((n, i) => {
    if (n.title) { close(true); if (bars.length) bars.at(-1).end = true; }
    else if (n.bar) close(false);
    // Une fin de ligne ferme la mesure, sauf si la levée écrite à la ligne suivante y tient encore.
    else if (n.line && barred && (sum >= size || sum + ahead(i) > size)) close(false);
    let left = n.ticks;
    while (!barred && sum + left > size) {
      const part = size - sum;
      now.push({ index: i, ticks: part, first: left === n.ticks, more: true });
      left -= part; sum = size; close(false);
    }
    now.push({ index: i, ticks: left, first: left === n.ticks, more: false });
    sum += left;
    if (!barred && sum === size) close(false);
  });
  close(true);
  if (bars.length) bars.at(-1).end = true;
  // Avec des barres écrites : une note qui déborde sur une mesure trop courte s'y prolonge, en remplissant les mesures entières qu'elle traverse.
  if (barred) for (let k = 0; k < bars.length; k++) {
    const b = bars[k], next = b.end ? null : bars[k + 1], last = b.parts.at(-1), over = b.ticks - size, rest = over % size;
    if (over <= 0 || last.ticks <= over || rest && next?.ticks !== size - rest) continue;
    const part = ticks => ({ index: last.index, ticks, first: false, more: true }), full = Array.from({ length: (over - rest) / size }, () => ({ parts: [part(size)], ticks: size, end: false }));
    last.ticks -= over; last.more = true; b.ticks = size;
    if (rest) { next.parts.unshift({ ...part(rest), more: false }); next.ticks = size; } else full.at(-1).parts[0].more = false;
    if (full.length) { full.at(-1).end = b.end; b.end = false; bars.splice(k + 1, 0, ...full); k += full.length; }
  }
  return bars.map((b, k) => {
    // Une levée et la fin d'une partie peuvent être plus courtes.
    const opening = !k || bars[k - 1].end, short = b.ticks < size;
    return {
      ticks: b.ticks, at: short && opening ? size - b.ticks : 0, wrong: b.ticks !== size && !(short && (opening || b.end)),
      items: b.parts.flatMap(p => { const all = figuresOf(p.ticks); return all.map((figure, j) => ({ index: p.index, figure, first: p.first && !j, tied: j < all.length - 1 || p.more })); }),
    };
  });
}

/** L'armure qui demande le moins d'altérations pour ces hauteurs, en nombre de dièses (négatif : bémols). */
export function fifthsOf(midis) {
  let best = 0, low = Infinity;
  for (const f of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) {
    const signed = signature(f), n = midis.filter(m => { const s = spell(m, f); return s.alter !== (signed[s.letter] ?? 0); }).length;
    if (n < low) { low = n; best = f; }
  }
  return best;
}

export const FLAGS = { eighth: 1, '16th': 2, '32nd': 3 };      // crochets de chaque figure
/** Notes d'un même temps, à relier par une barre : [{short, items}]. `at` : place de la première dans la mesure. */
export function beamGroups(items, at, meter) {
  const beat = /^(6|9|12)\/8$/.test(meter) ? 1.5 * QUARTER : QUARTER, groups = [];
  for (const i of items) {
    const n = Math.floor(at / beat), last = groups.at(-1), short = !i.rest && i.figure.type in FLAGS;
    if (short && last?.short && last.n === n) last.items.push(i); else groups.push({ short, n, items: [i] });
    at += i.figure.ticks;
  }
  return groups;
}
