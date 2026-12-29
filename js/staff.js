// Dessin des portées, en SVG. Rend du texte : fonctionne aussi hors du navigateur.
import { GLYPHS } from './glyphs.js';
import { figure, measures, signature, spell, staves } from './score.js';
import { TICKS } from './quantize.js';

const LETTER = 'CDEFGAB', STEM = 33, TOP = 58, BOTTOM = 42;
const SHARPS = [38, 35, 39, 36, 33, 37, 34], FLATS = [34, 37, 33, 36, 32, 35, 31];     // degrés de l'armure, en clé de sol
const WIDTH = { whole: 60, half: 46, quarter: 34, eighth: 25, '16th': 21 }, LOWEST = { sol: 30, fa: 18 };  // ligne du bas : mi4, sol2
const SIGNS = { 0: 'natural', 1: 'sharp', 2: 'doubleSharp', '-1': 'flat', '-2': 'doubleFlat' };
const RESTS = { whole: 'restWhole', half: 'restHalf', quarter: 'restQuarter', eighth: 'restEighth', '16th': 'rest16th' };
const f = n => +n.toFixed(1), glyph = (name, x, y) => `<path transform="translate(${f(x)} ${f(y)})" d="${GLYPHS[name]}"/>`;

/** Figures d'une mesure, avec les altérations à écrire. */
function read(bar, { key, parts }, signed) {
  const known = {};
  let at = 0;
  return bar.map(item => {
    const whole = !item.pitches.length && bar.length === 1, [type, dots] = whole ? ['whole', 0] : figure(item.ticks, parts), start = at;
    const heads = item.pitches.map(midi => {
      const s = spell(midi, key.fifths), name = s.letter + s.octave, shown = known[name] ?? signed[s.letter] ?? 0;
      const sign = !item.from && shown !== s.alter ? SIGNS[s.alter] : null;
      if (sign) known[name] = s.alter;
      return { degree: s.octave * 7 + LETTER.indexOf(s.letter), sign };
    });
    at += item.ticks;
    return { ...item, type, dots, whole, at: start, end: at, heads };
  });
}

/** Place de chaque instant d'une mesure, commune à toutes les portées : la plus longue des distances nécessaires. */
function columns(rows) {
  const need = rows.flat().map(i => {
    const signs = Math.max(0, ...rows.flat().filter(o => o.at === i.at).map(o => o.heads.filter(h => h.sign).length)) * 10;
    return { at: i.at, end: i.end, signs, width: Math.max(WIDTH[i.type] + 8 * i.dots, i.chord ? 9 * i.chord.length + 6 : 0) };
  });
  const x = new Map([[0, 12 + Math.max(0, ...need.filter(n => n.at === 0).map(n => n.signs))]]);
  for (const t of [...new Set(need.flatMap(n => [n.at, n.end]))].sort((a, b) => a - b)) {
    if (!t) continue;
    const signs = Math.max(0, ...need.filter(n => n.at === t).map(n => n.signs));
    x.set(t, Math.max(...[...x].map(([, v]) => v + 8), ...need.filter(n => n.end === t).map(n => x.get(n.at) + n.width)) + signs);
  }
  return x;
}

/**
 * `view` : voir `staves`. `width` : largeur en unités ; l'image s'adapte à la place disponible.
 * `touch` : ajoute des zones à toucher, avec `data-bar` et `data-track`, ou `data-note` sur les notes de la mélodie.
 *         Les têtes de note portent leur rang (`data-head`) et leur piste (`data-of`), pour les mettre en avant.
 * `names` : d'autres noms de portées, par piste, par exemple dans une autre langue.
 */
export function toSvg(song, { width = 760, ...options } = {}) {
  const rows = systems(song, { width, ...options });
  if (!rows.length) return '';
  const { y, height } = rows.at(-1);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 0 ${width + 4} ${f(y + height)}" role="img" fill="currentColor">`
    + '<style>.ligne{stroke:currentColor;stroke-width:.9;fill:none}.hampe{stroke:currentColor;stroke-width:1.3}.barre{stroke:currentColor;stroke-width:5}'
    + '.fin{stroke:currentColor;stroke-width:4}.liaison{stroke:currentColor;stroke-width:1.5;fill:none}text{font:600 14px system-ui,sans-serif}.piste{font-weight:400;font-size:12px;opacity:.7}.zone{fill:transparent}</style>'
    + `${rows.map(r => r.svg).join('')}</svg>`;
}

/** Les lignes de la partition, l'une sous l'autre : [{svg, y, height}]. Mêmes options que `toSvg`. */
export function systems(song, { width = 760, view = 'melody', touch = false, names = {} } = {}) {
  const { key, parts, size } = song, signed = signature(key.fifths), all = staves(song, view);
  const read_ = all.map(s => measures(song, s.notes, { chords: s.chords }).bars.map(bar => read(bar, song, signed)));
  const count = read_[0].length, many = all.length > 1;
  if (!count) return [];
  const head = 34 + 10 * Math.abs(key.fifths), first = head + 26;

  // Mesures réparties en lignes.
  const rows = [];
  let row = null;
  for (let i = 0; i < count; i++) {
    const x = columns(read_.map(s => s[i])), bar = { index: i, x, width: x.get(size * TICKS) }, start = rows.length > 1 ? head : first;
    if (!row || start + row.width + bar.width > width - 2) { row = { bars: [], width: 0 }; rows.push(row); }
    row.bars.push(bar);
    row.width += bar.width;
  }

  let y = 0;
  return rows.map((r, n) => {
    const above = y;
    let out = '';
    const from = n ? head : first, room = width - 2 - from, stretch = n === rows.length - 1 && r.width < room * .7 ? 1 : room / r.width, right = from + r.width * stretch;
    let up = null, down = 0;
    all.forEach((s, k) => {
      const low = LOWEST[s.clef], middle = low + 4, bars = r.bars.map(b => read_[k][b.index]);
      const degrees = bars.flat().flatMap(i => i.heads.map(h => h.degree));
      const top = y + (many && k ? 34 : TOP) + (many ? 12 : 0) + Math.max(0, Math.max(low + 8, ...degrees) - low - 10) * 5, base = top + 40;
      up ??= top;
      down = base;
      out += drawStaff({ s, k, bars, top, base, low, middle, from, right, stretch, n });
      y = base + (k < all.length - 1 ? 26 : BOTTOM) + Math.max(0, low - 2 - Math.min(low, ...degrees)) * 5;
    });
    let left = from;
    if (many) out += `<path class="ligne" d="M0 ${up}V${down}"/>`;
    for (const b of r.bars) { left += b.width * stretch; out += `<path class="ligne" d="M${f(left)} ${up}V${down}"/>`; }
    if (n === rows.length - 1) out += `<path class="fin" d="M${f(right - 2)} ${up}V${down}"/>`;
    return { svg: out, y: above, height: y - above };

    function drawStaff({ s, k, bars, top, base, low, middle, from, right, stretch, n }) {
      const yOf = degree => base - (degree - low) * 5, move = low - LOWEST.sol;
      let o = '', touchable = '';
      for (let i = 0; i < 5; i++) o += `<path class="ligne" d="M0 ${top + i * 10}H${f(right)}"/>`;
      o += s.clef === 'fa' ? glyph('clefFa', 4, top + 10) : glyph('clef', 4, base - 10);
      for (let i = 0; i < Math.abs(key.fifths); i++) o += glyph(key.fifths > 0 ? 'sharp' : 'flat', 32 + i * 10, yOf((key.fifths > 0 ? SHARPS : FLATS)[i] + move));
      if (many) o += `<text class="piste" x="0" y="${top - (s.chords ? 30 : 12)}">${n ? '' : names[s.id] ?? s.name}</text>`;
      if (!n) {
        const [a, b] = parts === 4 ? [size, 4] : [size * 3, 8];
        for (const [value, line] of [[a, top + 10], [b, top + 30]]) [...String(value)].forEach((d, i, digits) => { o += glyph(`n${d}`, head + 2 + (i - (digits.length - 1) / 2) * 16 + (digits.length > 1 ? 5 : 0), line); });
      }
      let left = from, open = bars[0]?.[0]?.from && n ? { x: from - 6 } : null;
      bars.forEach((items, b) => {
        const bar = r.bars[b], wide = bar.width * stretch, place = i => left + bar.x.get(i.at) * stretch;
        if (touch) touchable += `<rect class="zone" x="${f(left)}" y="${top - 12}" width="${f(wide)}" height="64" data-bar="${bar.index}" data-track="${s.id}"/>`;
        const highest = Math.min(top - 14, ...items.filter(i => i.heads.length).map(i => { const d = Math.max(...i.heads.map(h => h.degree)); return yOf(d) - (d < low + 8 ? STEM + 8 : 12); }));
        for (const i of items) if (i.chord) o += `<text x="${f(place(i))}" y="${f(highest)}">${i.chord.replace('#', '♯').replace(/^([A-G])b/, '$1♭')}</text>`;
        // Croches d'un même temps reliées par une barre.
        const groups = [];
        for (const i of items) {
          const last = groups.at(-1), short = i.heads.length > 0 && (i.type === 'eighth' || i.type === '16th');
          if (short && last?.short && Math.floor(last.items[0].at / TICKS) === Math.floor(i.at / TICKS)) last.items.push(i); else groups.push({ short, items: [i] });
        }
        for (const { short, items: group } of groups) {
          const i = group[0];
          if (!i.heads.length) {
            const x = i.whole ? left + wide / 2 - 6 : place(i);
            o += glyph(RESTS[i.type], x, i.type === 'whole' ? top + 10 : top + 20);
            if (i.dots) o += `<circle cx="${f(x + 15)}" cy="${top + 15}" r="1.8"/>`;
            continue;
          }
          const degrees = group.flatMap(g => g.heads.map(h => h.degree)), up = degrees.reduce((a, b) => a + b, 0) / degrees.length < middle, beamed = short && group.length > 1;
          const tip = g => up ? yOf(Math.max(...g.heads.map(h => h.degree))) - STEM : yOf(Math.min(...g.heads.map(h => h.degree))) + STEM;
          const beam = up ? Math.min(...group.map(tip)) : Math.max(...group.map(tip));
          group.forEach((g, j) => {
            const x = place(g), sx = up ? x + 11.2 : x + .6, high = Math.max(...g.heads.map(h => h.degree)), deep = Math.min(...g.heads.map(h => h.degree));
            g.heads.filter(h => h.sign).forEach((h, q) => { o += glyph(h.sign, x - 11 - 9 * q, yOf(h.degree)); });
            for (let d = low - 2; d >= deep; d -= 2) o += `<path class="ligne" d="M${f(x - 4)} ${yOf(d)}h20"/>`;
            for (let d = low + 10; d <= high; d += 2) o += `<path class="ligne" d="M${f(x - 4)} ${yOf(d)}h20"/>`;
            const mark = s.id === 'melody' && touch;
            o += `<g${touch ? ` data-head="${g.note}" data-of="${s.id}"` : ''}${s.notes[g.note]?.muted ? ' class="muette" opacity=".3"' : ''}>${g.heads.map(h => glyph(g.type === 'whole' ? 'whole' : g.type === 'half' ? 'half' : 'black', x, yOf(h.degree))).join('')}</g>`;
            if (mark) touchable += `<rect class="zone" x="${f(x - 6)}" y="${f(Math.min(yOf(high) - 24, top))}" width="24" height="${f(Math.max(48, base - Math.min(yOf(high) - 24, top)))}" data-note="${g.note}"/>`;
            if (g.dots) for (const h of g.heads) o += `<circle cx="${f(x + (g.type === 'whole' ? 21 : 16.5))}" cy="${yOf(h.degree) - ((h.degree - low) % 2 ? 0 : 5)}" r="1.8"/>`;
            if (g.type !== 'whole') {
              // Une hampe rejoint toujours le milieu de la portée.
              const end = beamed ? beam : up ? Math.min(tip(g), top + 20) : Math.max(tip(g), top + 20);
              o += `<path class="hampe" d="M${f(sx)} ${f(yOf(up ? deep : high) + (up ? -1.5 : 1.5))}V${f(end)}"/>`;
              if (short && !beamed) o += glyph((g.type === 'eighth' ? 'flag' : 'flag2') + (up ? 'Up' : 'Down'), sx - .6, end);
              if (beamed) {
                const line = (a, z, level) => { o += `<path class="barre" d="M${f(a)} ${f(beam + (up ? 1 : -1) * level * 7.5)}H${f(z)}"/>`; };
                const next = group[j + 1], nx = next && place(next) + (up ? 11.2 : .6);
                if (next) line(sx, nx, 0);
                if (g.type === '16th') {
                  if (next?.type === '16th') line(sx, nx, 1);
                  else if (group[j - 1]?.type !== '16th') { if (j) line(sx - 9, sx, 1); else line(sx, sx + 9, 1); }
                }
              }
            }
            const curve = (a, z) => g.heads.forEach(h => { const ty = yOf(h.degree) + (up ? 9 : -9); o += `<path class="liaison" d="M${f(a)} ${f(ty)}Q${f((a + z) / 2)} ${f(ty + (up ? 8 : -8))} ${f(z)} ${f(ty)}"/>`; });
            if (g.from && open) curve(open.x, x + 4);
            open = g.tied ? { x: x + 9 } : null;
            if (g.tied && b === bars.length - 1 && g === items.at(-1)) curve(open.x, right - 3);
          });
        }
        left += wide;
      });
      return `<g data-staff="${s.id}">${o}</g>${touchable}`;
    }
  });
}
