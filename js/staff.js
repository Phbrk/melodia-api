// Dessin de la portée, en SVG. Rend du texte : fonctionne aussi hors du navigateur.
import { GLYPHS } from './glyphs.js';
import { figure, measures, signature, spell } from './score.js';
import { TICKS } from './quantize.js';

const LETTER = 'CDEFGAB', STEM = 33, TOP = 58, BOTTOM = 42;
const SHARPS = [38, 35, 39, 36, 33, 37, 34], FLATS = [34, 37, 33, 36, 32, 35, 31];     // degrés de l'armure
const WIDTH = { whole: 60, half: 46, quarter: 34, eighth: 25, '16th': 21 }, BOTTOM_LINE = 30;  // mi4

/** `width` : largeur en unités ; l'image s'adapte à la place disponible. Dix unités entre deux lignes. */
export function toSvg(song, { width = 760 } = {}) {
  const { bars } = measures(song), { key, parts, size } = song, signed = signature(key.fifths);
  if (!bars.length) return '';
  const f = n => +n.toFixed(1), glyph = (name, x, y) => `<path transform="translate(${f(x)} ${f(y)})" d="${GLYPHS[name]}"/>`;
  const head = 34 + 10 * Math.abs(key.fifths), first = head + 26;

  // Place de chaque élément dans sa mesure.
  const laid = bars.map(bar => {
    const known = {};
    let at = 0, x = 12;
    const items = bar.map(item => {
      const whole = item.midi === null && bar.length === 1, [type, dots] = whole ? ['whole', 0] : figure(item.ticks, parts);
      const o = { ...item, type, dots, at, whole };
      if (item.midi !== null) {
        const s = spell(item.midi, key.fifths), name = s.letter + s.octave;
        o.degree = s.octave * 7 + LETTER.indexOf(s.letter);
        if (!item.from && (known[name] ?? signed[s.letter] ?? 0) !== s.alter) { o.sign = { 0: 'natural', 1: 'sharp', 2: 'doubleSharp', '-1': 'flat', '-2': 'doubleFlat' }[s.alter]; known[name] = s.alter; }
      }
      if (o.sign) x += 10;
      o.x = x;
      x += Math.max(WIDTH[type] + 8 * dots, item.chord ? 9 * item.chord.length + 6 : 0);
      at += item.ticks;
      return o;
    });
    return { items, width: x };
  });

  // Mesures réparties en lignes.
  const rows = [];
  let row = null;
  for (const bar of laid) {
    const start = rows.length > 1 ? head : first;
    if (!row || start + row.width + bar.width > width - 2) { row = { bars: [], width: 0 }; rows.push(row); }
    row.bars.push(bar);
    row.width += bar.width;
  }

  let out = '', y = 0;
  rows.forEach((r, n) => {
    const notes = r.bars.flatMap(b => b.items).filter(i => i.midi !== null).map(i => i.degree);
    const top = y + TOP + Math.max(0, Math.max(38, ...notes) - 40) * 5, base = top + 40, yOf = degree => base - (degree - BOTTOM_LINE) * 5;
    const from = n ? head : first, room = width - 2 - from, stretch = n === rows.length - 1 && r.width < room * .7 ? 1 : room / r.width;
    const right = from + r.width * stretch;
    for (let i = 0; i < 5; i++) out += `<path class="ligne" d="M0 ${top + i * 10}H${f(right)}"/>`;
    out += glyph('clef', 4, base - 10);
    for (let i = 0; i < Math.abs(key.fifths); i++) out += glyph(key.fifths > 0 ? 'sharp' : 'flat', 32 + i * 10, yOf((key.fifths > 0 ? SHARPS : FLATS)[i]));
    if (!n) {
      const [a, b] = parts === 4 ? [size, 4] : [size * 3, 8];
      for (const [value, line] of [[a, top + 10], [b, top + 30]]) [...String(value)].forEach((d, i, all) => { out += glyph(`n${d}`, head + 2 + (i - (all.length - 1) / 2) * 16 + (all.length > 1 ? 5 : 0), line); });
    }
    let left = from, open = null;
    if (n && r.bars[0].items[0].from) open = { x: from - 6, y: null };
    for (const bar of r.bars) {
      const place = i => left + i.x * stretch;
      for (const i of bar.items) if (i.chord) out += `<text x="${f(place(i))}" y="${f(Math.min(top - 14, ...bar.items.filter(o => o.midi !== null).map(o => yOf(o.degree) - (o.degree < 34 ? STEM + 8 : 12))))}">${i.chord.replace('#', '♯').replace(/^([A-G])b/, '$1♭')}</text>`;
      // Croches d'un même temps reliées par une barre.
      const groups = [];
      for (const i of bar.items) {
        const last = groups.at(-1), short = i.midi !== null && (i.type === 'eighth' || i.type === '16th');
        if (short && last?.short && Math.floor(last.items[0].at / TICKS) === Math.floor(i.at / TICKS)) last.items.push(i); else groups.push({ short, items: [i] });
      }
      for (const { short, items } of groups) {
        const i = items[0];
        if (i.midi === null) {
          const name = { whole: 'restWhole', half: 'restHalf', quarter: 'restQuarter', eighth: 'restEighth', '16th': 'rest16th' }[i.type];
          const x = i.whole ? left + bar.width * stretch / 2 - 6 : place(i), hang = i.type === 'whole' ? top + 10 : top + 20;
          out += glyph(name, x, hang);
          if (i.dots) out += `<circle cx="${f(x + 15)}" cy="${top + 15}" r="1.8"/>`;
          continue;
        }
        const mean = items.reduce((s, o) => s + o.degree, 0) / items.length, up = mean < 34, beamed = short && items.length > 1;
        const ends = items.map(o => yOf(o.degree) + (up ? -STEM : STEM)), beam = up ? Math.min(...ends) : Math.max(...ends);
        items.forEach((o, k) => {
          const x = place(o), cy = yOf(o.degree), sx = up ? x + 11.2 : x + .6;
          if (o.sign) out += glyph(o.sign, x - 11, cy);
          for (let d = 28; d >= o.degree; d -= 2) out += `<path class="ligne" d="M${f(x - 4)} ${yOf(d)}h20"/>`;
          for (let d = 40; d <= o.degree; d += 2) out += `<path class="ligne" d="M${f(x - 4)} ${yOf(d)}h20"/>`;
          out += glyph(o.type === 'whole' ? 'whole' : o.type === 'half' ? 'half' : 'black', x, cy);
          if (o.dots) out += `<circle cx="${f(x + (o.type === 'whole' ? 21 : 16.5))}" cy="${cy - (o.degree % 2 ? 0 : 5)}" r="1.8"/>`;
          if (o.type !== 'whole') {
            let end = beamed ? beam : cy + (up ? -STEM : STEM);
            // Une hampe rejoint toujours le milieu de la portée.
            if (!beamed) end = up ? Math.min(end, top + 20) : Math.max(end, top + 20);
            out += `<path class="hampe" d="M${f(sx)} ${f(cy + (up ? -1.5 : 1.5))}V${f(end)}"/>`;
            if (short && !beamed) out += glyph((o.type === 'eighth' ? 'flag' : 'flag2') + (up ? 'Up' : 'Down'), sx - .6, end);
            if (beamed) {
              const bar2 = (a, b, level) => { const yy = beam + (up ? 1 : -1) * level * 7.5; out += `<path class="barre" d="M${f(a)} ${f(yy)}H${f(b)}"/>`; };
              const next = items[k + 1], nx = next && place(next) + (up ? 11.2 : .6);
              if (next) bar2(sx, nx, 0);
              if (o.type === '16th') {
                if (next?.type === '16th') bar2(sx, nx, 1);
                else if (items[k - 1]?.type !== '16th') k ? bar2(sx - 9, sx, 1) : bar2(sx, sx + 9, 1);
              }
            }
          }
          const ty = cy + (up ? 9 : -9), bend = up ? 8 : -8;
          if (o.from && open) out += `<path class="liaison" d="M${f(open.x)} ${f(ty)}Q${f((open.x + x + 4) / 2)} ${f(ty + bend)} ${f(x + 4)} ${f(ty)}"/>`;
          open = o.tied ? { x: x + 9 } : null;
          if (o.tied && bar === r.bars.at(-1) && o === bar.items.at(-1)) out += `<path class="liaison" d="M${f(open.x)} ${f(ty)}Q${f((open.x + right) / 2)} ${f(ty + bend)} ${f(right - 3)} ${f(ty)}"/>`;
        });
      }
      left += bar.width * stretch;
      out += `<path class="ligne" d="M${f(left)} ${top}v40"/>`;
    }
    if (n === rows.length - 1) out += `<path class="fin" d="M${f(right - 2)} ${top}v40"/>`;
    y = base + BOTTOM + Math.max(0, BOTTOM_LINE - 2 - Math.min(BOTTOM_LINE, ...notes)) * 5;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-2 0 ${width + 4} ${f(y)}" role="img" fill="currentColor">`
    + '<style>.ligne{stroke:currentColor;stroke-width:.9;fill:none}.hampe{stroke:currentColor;stroke-width:1.3}.barre{stroke:currentColor;stroke-width:5}'
    + '.fin{stroke:currentColor;stroke-width:4}.liaison{stroke:currentColor;stroke-width:1.5;fill:none}text{font:600 14px system-ui,sans-serif}</style>'
    + `${out}</svg>`;
}
