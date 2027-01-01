// La mise en page d'une partition où chaque note porte quelque chose en dessous : mesures, lignes, et dessin de chaque portée.
// Aucune dépendance au navigateur : `sheet.js` s'en sert pour la page, `sheet-print.js` pour le PDF.
import { FLAGS, beamGroups, fifthsOf } from './figures.js';
import { GLYPHS } from './glyphs.js';
import { signature, spell } from './score.js';

const LOW = 30, STEM = 33, LETTERS = 'CDEFGAB';               // LOW : mi de la ligne du bas, en degrés depuis do
const SHARPS = [38, 35, 39, 36, 33, 37, 34], FLATS = [34, 37, 33, 36, 32, 35, 31];
const ROOM = { whole: 58, half: 44, quarter: 34, eighth: 27, '16th': 23, '32nd': 22 };
const RESTS = { whole: 'restWhole', half: 'restHalf', quarter: 'restQuarter', eighth: 'restEighth', '16th': 'rest16th', '32nd': 'rest16th' };
const SIGNS = { 0: 'natural', 1: 'sharp', 2: 'doubleSharp', '-1': 'flat', '-2': 'doubleFlat' };
export { RESTS, STEM };

export const f = n => +n.toFixed(1);
export const glyph = (name, x, y) => `<path transform="translate(${f(x)} ${f(y)})" d="${GLYPHS[name]}"/>`;

/**
 * Range des mesures en lignes et dessine leurs portées. `notes` : voir `showSheet` ; `bars` : celles de `cutBars`, dont chaque figure reçoit
 * avant l'appel `rest`, `tile` (largeur de ce qui se cale sous la tête) et `wide` (largeur de tout ce qui est dessous).
 * Rend [{title, cols, svg, width, height}] : `cols`, les figures de la ligne, avec `left` et `room` (la colonne) et `x` (le milieu de la tête).
 */
export function engrave(notes, bars, { width, k = 1, meter, tempo, marks = false }) {
  const midis = notes.flatMap(n => n.pitches), fifths = fifthsOf(midis), signed = signature(fifths);
  // Pour une mélodie très aiguë, la clé s'écrit une octave plus haut pour rester lisible.
  const high = [...midis].sort((a, b) => a - b)[midis.length >> 1] >= 83 ? 12 : 0;
  for (const b of bars) {
    const known = {};
    for (const it of b.items) it.heads = notes[it.index].pitches.map(m => {
      const s = spell(m - high, fifths), degree = s.octave * 7 + LETTERS.indexOf(s.letter), now = known[degree] ?? signed[s.letter] ?? 0;
      const sign = it.first && now !== s.alter ? SIGNS[s.alter] : null;
      if (sign) known[degree] = s.alter;
      return { degree, sign };
    });
  }
  for (const b of bars) for (const it of b.items) {
    it.pad = it.heads.some(h => h.sign) ? 11 * k : 0;
    it.w = Math.max((ROOM[it.figure.type] + 7 * it.figure.dots) * k, it.wide + 5 * k) + it.pad;
    it.x = it.pad + Math.max(it.tile / 2, 11 * k);             // milieu de la tête de note
  }
  const sign = (31 + 10 * Math.abs(fifths)) * k, digits = 26 * k, edge = 9 * k;
  // Des mesures entières par ligne ; une mesure plus large que l'écran se coupe entre deux temps.
  const lines = [];
  let line = null, room = 0;
  const open = title => { line = { title, head: sign + (lines.length ? 0 : digits), parts: [], w: 0 }; room = width - line.head - 2; lines.push(line); };
  const push = (b, items, last) => { const w = items.reduce((s, it) => s + it.w, 0) + (last ? edge : 0) + (items[0] === b.items[0] ? edge * .6 : 0); if (line.w + w > room && line.parts.length) open(null); line.parts.push({ b, items, w, last, start: items[0] === b.items[0] }); line.w += w; };
  for (const b of bars) {
    const { title } = notes[b.items[0].index];
    if (!line || title && b.items[0].first) open(title);
    const whole = b.items.reduce((s, it) => s + it.w, 0) + 1.6 * edge;
    if (whole <= room) { push(b, b.items, true); continue; }
    if (line.parts.length && whole <= width - sign - 2) { open(null); push(b, b.items, true); continue; }
    const groups = beamGroups(b.items, b.at, meter).flatMap(g => g.items.reduce((s, it) => s + it.w, 0) > room - edge * 2 ? g.items.map(it => [it]) : [g.items]);
    groups.forEach((g, i) => push(b, g, i === groups.length - 1));
  }
  // Chaque ligne s'étire jusqu'au bord, sauf quand elle est trop courte.
  return lines.map((l, i) => {
    const cols = l.parts.flatMap(p => p.items), end = i === lines.length - 1 || lines[i + 1].title, space = width - l.head - 2, spare = space - l.w;
    const extra = spare > 0 && (!end || l.w > space * .75) ? spare / cols.length : 0;
    let x = l.head;
    for (const p of l.parts) {
      p.x = x;
      if (p.start) x += edge * .6;
      for (const it of p.items) { it.left = x; it.room = it.w + extra; x += it.room; }
      if (p.last) x += edge;
      p.right = x;
    }
    l.right = x;
    return { title: l.title, cols, ...drawLine(l, { k, fifths, high, first: !i, last: i === lines.length - 1, meter, tempo, marks }) };
  });
}

function drawLine(l, { k, fifths, high, first, last, meter, tempo, marks }) {
  // Portée posée de 0 à 40 ; `box` retient jusqu'où montent et descendent hampes, barres et lignes supplémentaires.
  const cols = l.parts.flatMap(p => p.items), top = 0, base = 40, box = { up: first ? -34 : -14, down: 54 };
  if (high) box.up = Math.min(box.up, -30);
  const y = d => base - (d - LOW) * 5, X = v => v / k;       // tout le dessin est en unités de portée : dix entre deux lignes
  let o = '';
  for (let i = 0; i < 5; i++) o += `<path class="li" d="M0 ${top + i * 10}H${f(X(l.right))}"/>`;
  o += glyph('clef', 3, base - 10) + (high ? `<text x="10" y="${top - 16}">8</text>` : '');
  for (let i = 0; i < Math.abs(fifths); i++) o += glyph(fifths > 0 ? 'sharp' : 'flat', 31 + i * 10, y((fifths > 0 ? SHARPS : FLATS)[i]));
  if (first) {
    meter.split('/').forEach((v, i) => [...v].forEach((d, j, all) => { o += glyph('n' + d, 32 + 10 * Math.abs(fifths) + (j - (all.length - 1) / 2) * 13 + (all.length > 1 ? 3 : 0), top + 10 + 20 * i); }));
    o += `<g transform="translate(4 ${top - 21}) scale(.62)">${glyph('black', 0, 0)}<path class="st" d="M11.2 -1.5V-30"/></g><text x="16" y="${top - 18}">= ${tempo}</text>`;
  }
  for (const p of l.parts) {
    if (marks && p.b.wrong) o += `<rect class="m-off" x="${f(X(p.x))}" y="${top - 5}" width="${f(X(p.right - p.x))}" height="50"/>`;
    const at = p.b.items.slice(0, p.b.items.indexOf(p.items[0])).reduce((s, it) => s + it.figure.ticks, p.b.at);
    for (const g of beamGroups(p.items, at, meter)) o += drawGroup(g, { X, y, top, box });
    if (p.last) { const x = f(X(p.right)); o += `<path class="li" d="M${x} ${top}V${base}"/>`; }
  }
  if (last) o += `<path class="fin" d="M${f(X(l.right) - 1.5)} ${top}V${base}"/><path class="li" d="M${f(X(l.right) - 6)} ${top}V${base}"/>`;
  // Liaisons, y compris celles qui passent à la ligne.
  cols.forEach((it, i) => {
    const before = it.first || it.rest ? null : cols[i - 1], from = !it.first && !it.rest && !before ? X(l.head) - 6 : null, mine = X(it.left + it.x);
    const arc = (a, z) => { for (const h of it.heads) { const s = it.up ? 1 : -1, q = y(h.degree) + 9 * s; o += `<path class="tie" d="M${f(a)} ${f(q)}Q${f((a + z) / 2)} ${f(q + 8 * s)} ${f(z)} ${f(q)}"/>`; } };
    if (from !== null) arc(from, mine);
    if (before) arc(X(before.left + before.x) + 2, mine - 2);
    if (it.tied && i === cols.length - 1) arc(mine + 2, X(l.right) - 3);
  });
  // Une liaison sous les notes graves garde sa place.
  for (const it of cols) if (it.tied) for (const h of it.heads) if (it.up) box.down = Math.max(box.down, y(h.degree) + 20); else box.up = Math.min(box.up, y(h.degree) - 20);
  const tall = box.down - box.up, height = tall * k;
  return { width: f(l.right + 2), height, svg: `<svg width="${f(l.right + 2)}" height="${f(height)}" viewBox="0 ${f(box.up)} ${f(X(l.right + 2))} ${f(tall)}" aria-hidden="true">${o}</svg>` };
}

function drawGroup({ short, items }, { X, y, top, box }) {
  let o = '';
  const reach = (...ys) => { box.up = Math.min(box.up, ...ys.map(v => v - 3)); box.down = Math.max(box.down, ...ys.map(v => v + 5)); };
  const dot = (x, yy) => `<circle cx="${f(x)}" cy="${f(yy)}" r="1.9"/>`;
  if (!items[0].heads.length) {
    const [it] = items, x = X(it.left + it.x) - 5;
    return `<g data-of="${it.index}">${glyph(RESTS[it.figure.type], x, it.figure.type === 'whole' ? top + 10 : top + 20)}${it.figure.dots ? dot(x + 16, top + 15) : ''}${it.figure.triplet ? `<text x="${f(x + 2)}" y="${top - 5}">3</text>` : ''}</g>`;
  }
  const all = items.flatMap(it => it.heads.map(h => h.degree)), far = Math.max(...all) + Math.min(...all), up = far < 2 * (LOW + 4), beamed = short && items.length > 1, s = up ? 1 : -1;
  const stem = it => X(it.left + it.x) + (up ? 5.2 : -5.4);
  const tip = it => { const d = it.heads.map(h => h.degree), t = up ? y(Math.max(...d)) - STEM : y(Math.min(...d)) + STEM; return up ? Math.min(t, top + 20) : Math.max(t, top + 20); };
  // Barre légèrement penchée, assez loin de chaque tête.
  const a = stem(items[0]), z = stem(items.at(-1)), slope = beamed ? Math.max(-6, Math.min(6, (tip(items.at(-1)) - tip(items[0])) * .5)) / (z - a) : 0;
  const shift = beamed ? items.map(it => tip(it) - slope * (stem(it) - a)).reduce((m, v) => up ? Math.min(m, v) : Math.max(m, v)) : 0;
  const end = it => beamed ? shift + slope * (stem(it) - a) : tip(it);
  items.forEach((it, j) => {
    it.up = up;
    const x = X(it.left + it.x) - 5.9, { type, dots } = it.figure, d = it.heads.map(h => h.degree), hi = Math.max(...d), lo = Math.min(...d);
    let head = '';
    reach(y(hi) - 9, y(lo) + 9);
    it.heads.filter(h => h.sign).forEach((h, q) => { head += glyph(h.sign, x - 11 - 8 * q, y(h.degree)); });
    for (let g = LOW - 2; g >= lo; g -= 2) o += `<path class="li" d="M${f(x - 4)} ${y(g)}h20"/>`;
    for (let g = LOW + 10; g <= hi; g += 2) o += `<path class="li" d="M${f(x - 4)} ${y(g)}h20"/>`;
    head += it.heads.map(h => glyph(type === 'whole' ? 'whole' : type === 'half' ? 'half' : 'black', type === 'whole' ? x - 2.5 : x, y(h.degree))).join('');
    if (dots) for (const h of it.heads) head += dot(x + (type === 'whole' ? 19 : 16.5), y(h.degree) - ((h.degree - LOW) % 2 ? 0 : 5));
    o += `<g data-of="${it.index}">${head}</g>`;
    if (type === 'whole') return;
    const sx = stem(it), e = end(it), flags = FLAGS[type] ?? 0;
    reach(e);
    o += `<path class="st" d="M${f(sx)} ${f(y(up ? lo : hi) - 1.5 * s)}V${f(e)}"/>`;
    if (flags && !beamed) o += glyph((flags > 1 ? 'flag2' : 'flag') + (up ? 'Up' : 'Down'), sx - .6, e);
    const next = items[j + 1], prev = items[j - 1];
    if (beamed) for (let q = 0; q < flags; q++) {
      const bar = (x0, x1) => { const at = v => shift + slope * (v - a) + s * (2.4 + 7.5 * q); return `<path class="be" d="M${f(x0)} ${f(at(x0))}L${f(x1)} ${f(at(x1))}"/>`; };
      const has = o => o && FLAGS[o.figure.type] > q;
      if (has(next)) o += bar(sx - .6, stem(next) + .6);
      else if (!has(prev)) o += prev ? bar(sx - 9, sx) : bar(sx, sx + 9);
    }
    const alone = !beamed && it.figure.triplet;
    if (it.figure.triplet) reach(e + (up ? -14 : 14));
    if (alone || beamed && !j && it.figure.triplet) o += `<text x="${f((beamed ? (a + z) / 2 : x + 6) - 4)}" y="${f(beamed ? (end(items[0]) + end(items.at(-1))) / 2 + (up ? -4 : 13) : up ? e - 4 : e + 13)}">3</text>`;
  });
  return o;
}
