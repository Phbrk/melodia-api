// Une partition où chaque note porte ce qu'on veut en dessous : le trou d'un harmonica, un doigté, des paroles.
// Ce qui est sous la portée reste de vrais éléments de la page, fournis par l'appli : ils se touchent et s'allument comme ailleurs.
// Les couleurs suivent la page : `--m-ink` (notes), `--m-line` (portée), `--m-wrong` (mesures fausses).
import { FLAGS, beamGroups, cutBars, fifthsOf } from './figures.js';
import { GLYPHS } from './glyphs.js';
import { signature, spell } from './score.js';

const LOW = 30, STEM = 33, LETTERS = 'CDEFGAB';               // LOW : mi de la ligne du bas, en degrés depuis do
const SHARPS = [38, 35, 39, 36, 33, 37, 34], FLATS = [34, 37, 33, 36, 32, 35, 31];
const ROOM = { whole: 58, half: 44, quarter: 34, eighth: 27, '16th': 23, '32nd': 22 };
const RESTS = { whole: 'restWhole', half: 'restHalf', quarter: 'restQuarter', eighth: 'restEighth', '16th': 'rest16th', '32nd': 'rest16th' };
const SIGNS = { 0: 'natural', 1: 'sharp', 2: 'doubleSharp', '-1': 'flat', '-2': 'doubleFlat' };
const STYLE = `
.m-sheet .m-system { position: relative; display: flex; align-items: flex-start; margin-bottom: 1rem; }
.m-sheet .m-system > svg { position: absolute; top: 0; left: 0; overflow: visible; pointer-events: none; }
.m-sheet .m-column { flex: none; box-sizing: border-box; min-height: 1rem; }
.m-sheet svg, .m-figure { --ink: var(--m-ink, currentColor); --line: var(--m-line, var(--ink)); fill: var(--ink); }
:is(.m-sheet svg, .m-figure) :is(.li, .st, .be, .fin, .tie) { fill: none; stroke: var(--ink); }
.m-sheet .li { stroke-width: .9; stroke: var(--line); } :is(.m-sheet, .m-figure) .st { stroke-width: 1.3; } .m-sheet .be { stroke-width: 5; } .m-sheet .fin { stroke-width: 3; } .m-sheet .tie { stroke-width: 1.5; }
.m-sheet .m-off { fill: var(--m-wrong, #c33); opacity: .2; } .m-sheet svg text, .m-figure text { font: 600 14px system-ui, sans-serif; }`;
/** Le style n'est ajouté qu'une fois, au début de la page : celui de l'appli passe après. */
export function addStyle() {
  if (document.querySelector('#m-sheet-style')) return;
  const el = document.createElement('style');
  el.id = 'm-sheet-style'; el.textContent = STYLE;
  document.head.prepend(el);
}

const f = n => +n.toFixed(1);
const glyph = (name, x, y) => `<path transform="translate(${f(x)} ${f(y)})" d="${GLYPHS[name]}"/>`;

/** Une figure seule, pour un bouton : tête, hampe, crochets et point. */
export function figureIcon({ type, dots, triplet }, { rest = false } = {}) {
  const flags = FLAGS[type] ?? 0;
  addStyle();
  if (rest) return `<svg class="m-figure" viewBox="-7 -26 34 46" aria-hidden="true">${glyph(RESTS[type], 2, type === 'whole' ? -8 : 0)}${dots ? '<circle cx="20" cy="-5" r="2.4"/>' : ''}${triplet ? '<text x="19" y="-14">3</text>' : ''}</svg>`;
  return `<svg class="m-figure" viewBox="-7 -36 34 46" aria-hidden="true"><g>${glyph(type === 'whole' ? 'whole' : type === 'half' ? 'half' : 'black', 0, 0)}</g>${type === 'whole' ? '' : `<path class="st" d="M11.2 -1.5V-${STEM}"/>`}${flags ? glyph(flags > 1 ? 'flag2Up' : 'flagUp', 10.6, -STEM) : ''}${dots ? '<circle cx="19" cy="-3" r="2.4"/>' : ''}${triplet ? '<text x="19" y="-20">3</text>' : ''}</svg>`;
}
/**
 * Pose une partition dans `box`, sur toute sa largeur, et la refait quand la largeur change.
 * `notes` : {pitches, ticks, el, bar, line, title}. `pitches` : numéros MIDI, vide pour un silence. `ticks` : durée, 24 par noire.
 * `el` : l'élément à mettre sous la note, dont le premier enfant se cale sous la tête. `title` : élément à montrer au-dessus, devant une nouvelle partie.
 * `bar`, `line` : voir `cutBars`. `marks` : colore les mesures fausses. `scale` : taille, 1 pour dix points entre deux lignes.
 * Rend {wrong, setPitches(liste), setScale(taille), redraw(), close()} ; `wrong` : nombre de mesures fausses.
 * Chaque colonne porte `data-index`, le rang de sa note ; `el` est sorti de la page par le prochain dessin, sans être recréé.
 */
export function showSheet(box, { notes, meter, tempo, marks = false, scale = 1 }) {
  addStyle();
  const bars = cutBars(notes, meter), wrong = bars.filter(b => b.wrong).length;
  // Une colonne par figure. Seule la première figure d'une note porte son élément.
  for (const b of bars) for (const it of b.items) {
    const n = notes[it.index];
    it.rest = !n.pitches.length;
    it.el = it.first && n.el || document.createElement('span');
    it.el.classList.add('m-column'); it.el.dataset.index = it.index;
    if (it.rest) it.el.dataset.rest = '';
  }
  const stage = document.createElement('div');
  stage.className = 'm-system';
  box.classList.add('m-sheet');
  let seen = 0;

  function write() {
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
    return { fifths, high };
  }

  function redraw() {
    const width = box.clientWidth;
    if (!width) return;
    // La page ne doit pas sauter pendant que la partition est démontée.
    const hold = box.style.minHeight;
    if (box.childElementCount) box.style.minHeight = box.offsetHeight + 'px';
    const k = scale;
    seen = width;
    const { fifths, high } = write();
    // Mesurer d'abord ce qui va sous les notes, tout ensemble.
    stage.replaceChildren(...bars.flatMap(b => b.items.map(it => { it.el.style.width = it.el.style.paddingLeft = it.el.style.marginLeft = ''; return it.el; })));
    box.replaceChildren(stage);
    for (const b of bars) for (const it of b.items) {
      const n = it.first && it.el.firstElementChild;
      it.tile = n ? n.offsetWidth : 0;
      it.pad = it.heads.some(h => h.sign) ? 11 * k : 0;
      it.w = Math.max((ROOM[it.figure.type] + 7 * it.figure.dots) * k, (it.first && !it.rest ? it.el.offsetWidth : 0) + 5 * k) + it.pad;
      it.x = it.pad + Math.max(it.tile / 2, 11 * k);           // milieu de la tête de note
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
    const page = document.createDocumentFragment();
    lines.forEach((l, i) => {
      const cols = l.parts.flatMap(p => p.items), end = i === lines.length - 1 || lines[i + 1].title, space = width - l.head - 2, spare = space - l.w;
      const extra = spare > 0 && (!end || l.w > space * .75) ? spare / cols.length : 0;
      if (l.title) page.append(l.title);
      const el = document.createElement('div'); el.className = 'm-system';
      let x = l.head, flow = 0;                                // flow : où finit la colonne d'avant
      for (const p of l.parts) {
        p.x = x;
        if (p.start) x += edge * .6;
        for (const it of p.items) {
          it.left = x;
          Object.assign(it.el.style, { marginLeft: f(x - flow) + 'px', paddingLeft: f(Math.max(0, it.x - it.tile / 2)) + 'px', width: f(it.w + extra) + 'px' });
          x = flow = x + it.w + extra;
        }
        if (p.last) x += edge;
        p.right = x;
      }
      l.right = x;
      const { svg, height } = drawLine(l, { k, fifths, high, first: !i, last: i === lines.length - 1 });
      el.style.paddingTop = f(height) + 'px';
      el.innerHTML = svg;
      el.append(...cols.map(it => it.el));
      page.append(el);
    });
    box.replaceChildren(page);
    box.style.minHeight = hold;
  }

  function drawLine(l, { k, fifths, high, first, last }) {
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
      for (const g of beamGroups(p.items, at, meter)) o += drawGroup(g, { X, y, top, base, box });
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
    return { height, svg: `<svg width="${f(l.right + 2)}" height="${f(height)}" viewBox="0 ${f(box.up)} ${f(X(l.right + 2))} ${f(tall)}" aria-hidden="true">${o}</svg>` };
  }

  function drawGroup({ short, items }, { X, y, top, base, box }) {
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

  redraw();
  const watch = new ResizeObserver(() => { if (!box.isConnected) return watch.disconnect(); if (Math.abs(box.clientWidth - seen) > 1) redraw(); });
  watch.observe(box);
  // Une police qui arrive après coup change la largeur de ce qui est sous les notes.
  let open = true;
  document.fonts?.ready.then(() => { if (open && box.isConnected) redraw(); });
  return {
    wrong, redraw,
    setPitches(list) { list.forEach((pitches, i) => { notes[i].pitches = pitches; }); redraw(); },
    setScale(value) { scale = value; redraw(); },
    close() { open = false; watch.disconnect(); },
  };
}
