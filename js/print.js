// La partition en PDF, sur des pages A4 prêtes à imprimer. Écrit à la main, sans dépendance : des traits, donc net à toute taille.
import { GLYPHS } from './glyphs.js';
import { audible } from './score.js';
import { systems } from './staff.js';

const PAGE = [595, 842], EDGE = 42, ROOM = PAGE[0] - 2 * EDGE, WIDTH = 900, SCALE = ROOM / (WIDTH + 4);   // en points ; une portée fait 8 mm de haut
const f = n => String(+n.toFixed(2));
// Les signes que les polices de tout lecteur PDF connaissent en plus du latin courant.
const EXTRA = { '€': 128, '‚': 130, '„': 132, '…': 133, 'Š': 138, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153, 'š': 154, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
const code = c => { const n = c.codePointAt(0); return EXTRA[c] ?? (n >= 32 && n < 127 || n >= 160 && n < 256 ? n : null); };
const bytes = text => [...text].map(c => code(c) ?? code(c.normalize('NFD')[0]) ?? 63);
const words = text => `(${bytes(text).map(n => n < 127 && !'()\\'.includes(String.fromCharCode(n)) ? String.fromCharCode(n) : '\\' + n.toString(8).padStart(3, '0')).join('')})`;
const write = (text, x, y, size, font = 'B') => `BT /${font} ${f(size)} Tf 1 0 0 -1 ${f(x)} ${f(y)} Tm ${words(text)} Tj ET\n`;

/** Un chemin SVG (M, L, H, V, Q, Z) en tracé PDF. */
function path(d) {
  let x = 0, y = 0, o = '';
  for (const [, letter, rest] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const n = (rest.match(/-?[\d.]+/g) ?? []).map(Number), kind = letter.toUpperCase(), step = { M: 2, L: 2, H: 1, V: 1, Q: 4, Z: 0 }[kind], near = letter !== kind;
    if (step === undefined) throw new Error(`Tracé inconnu : ${letter}`);
    if (!step) { o += 'h '; continue; }
    for (let i = 0; i < n.length; i += step) {
      const dx = near ? x : 0, dy = near ? y : 0, px = x, py = y;
      if (kind === 'H') x = n[i] + dx;
      else if (kind === 'V') y = n[i] + dy;
      else [x, y] = [n[i + step - 2] + dx, n[i + step - 1] + dy];
      if (kind === 'Q') {
        const cx = n[i] + dx, cy = n[i + 1] + dy;
        o += `${[px + (cx - px) * 2 / 3, py + (cy - py) * 2 / 3, x + (cx - x) * 2 / 3, y + (cy - y) * 2 / 3, x, y].map(f).join(' ')} c `;
      } else o += `${f(x)} ${f(y)} ${kind === 'M' && !i ? 'm' : 'l'} `;
    }
  }
  return o;
}

const PEN = { ligne: .9, hampe: 1.3, barre: 5, fin: 4, liaison: 1.5 }, NAMES = new Map(Object.entries(GLYPHS).map(([name, d]) => [d, name]));
const place = (name, x, y, size = 1) => `q ${f(size)} 0 0 ${f(size)} ${f(x)} ${f(y)} cm /${name} Do Q\n`;
const circle = (x, y, r) => {
  const c = r * .5523;
  return `${f(x + r)} ${f(y)} m ${[[r, c, c, r, 0, r], [-c, r, -r, c, -r, 0], [-r, -c, -c, -r, 0, -r], [c, -r, r, -c, r, 0]].map(p => p.map((v, i) => f(v + (i % 2 ? y : x))).join(' ') + ' c').join(' ')} f\n`;
};

/** Le dessin de `staff.js`, en PDF. Il ne contient que des tracés, des points et des textes. */
function translate(svg) {
  let o = '';
  for (const [, tag, list, text] of svg.matchAll(/<(path|circle|text) ([^>]*?)\/?>([^<]*)/g)) {
    const a = Object.fromEntries([...list.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    if (tag === 'circle') o += circle(+a.cx, +a.cy, +a.r);
    else if (tag === 'path') {
      if (a.class) o += `${PEN[a.class]} w ${path(a.d)}S\n`;
      else { const [x, y] = a.transform.match(/-?[\d.]+/g); o += place(NAMES.get(a.d), +x, +y); }
    } else if (a.class) o += `.35 g ${write(text, +a.x, +a.y, 12, 'R')}0 g\n`;
    else {
      // Un accord : la lettre, son altération dessinée, puis sa qualité.
      const [, letter, sign, quality] = /^(.)([♯♭]*)(.*)$/.exec(text), x = +a.x, y = +a.y;
      o += write(letter, x, y, 14);
      [...sign].forEach((s, i) => { o += place(s === '♯' ? 'sharp' : 'flat', x + 11 + 6 * i, y - 6, .55); });
      if (quality) o += write(quality, x + 11 + 7 * sign.length, y, 14);
    }
  }
  return o;
}

/** Coupe un titre en lignes, entre deux mots si possible. */
function wrap(text, most) {
  const lines = [''];
  for (const word of text.split(' ').flatMap(w => w.match(new RegExp(`.{1,${most}}`, 'gu')) ?? [])) {
    if (lines.at(-1) && lines.at(-1).length + word.length >= most) lines.push('');
    lines[lines.length - 1] += (lines.at(-1) && ' ') + word;
  }
  return lines;
}

/** Partition au format PDF (Uint8Array). `view` : voir `staves` ; `names` : voir `toSvg`. */
export function toPdf(edited, { view = 'melody', names = {} } = {}) {
  const song = audible(edited), title = String(song.title).normalize('NFC').replace(/\s+/g, ' ').trim(), big = title.length <= 35;
  const pages = [];
  let y = EDGE, o = '';
  for (const line of wrap(title, big ? 35 : 50)) { y += big ? 20 : 16; o += write(line, EDGE, y, big ? 20 : 14); }
  y += 22;
  // Le tempo : une noire, pointée si le temps se divise en trois.
  o += place('black', EDGE, y - 3, .5) + `.7 w ${f(EDGE + 5.6)} ${f(y - 3.7)} m ${f(EDGE + 5.6)} ${f(y - 17)} l S\n` + (song.parts === 3 ? circle(EDGE + 9, y - 4, 1) : '')
    + write(`= ${Math.round(song.tempo)}`, EDGE + (song.parts === 3 ? 14 : 11), y, 10, 'R');
  for (const row of systems(song, { width: WIDTH, view, names })) {
    const height = row.height * SCALE;
    if (y + height > PAGE[1] - EDGE && y > EDGE) { pages.push(o); o = ''; y = EDGE; }
    o += `q ${SCALE.toFixed(4)} 0 0 ${SCALE.toFixed(4)} ${f(EDGE + 2 * SCALE)} ${f(y - row.y * SCALE)} cm\n${translate(row.svg)}Q\n`;
    y += height;
  }
  pages.push(o);
  if (pages.length > 1) pages.forEach((_, i) => { pages[i] += write(`${i + 1} / ${pages.length}`, PAGE[0] / 2 - 8, PAGE[1] - 22, 9, 'R'); });

  // Le fichier : des objets numérotés, puis la table qui dit où chacun commence.
  const objects = ['<</Type/Catalog/Pages 2 0 R>>', null], add = text => objects.push(text), stream = (head, body) => add(`<<${head}/Length ${body.length}>>\nstream\n${body}\nendstream`);
  const font = name => `${add(`<</Type/Font/Subtype/Type1/BaseFont/${name}/Encoding/WinAnsiEncoding>>`)} 0 R`;
  const fonts = `/B ${font('Helvetica-Bold')}/R ${font('Helvetica')}`, used = Object.keys(GLYPHS).filter(name => pages.some(p => p.includes(`/${name} Do`)));
  const signs = used.map(name => `/${name} ${stream('/Type/XObject/Subtype/Form/BBox[-60 -60 60 60]', path(GLYPHS[name]) + 'f')} 0 R`).join('');
  const kids = pages.map(p => {
    const body = stream('', `1 0 0 -1 0 ${PAGE[1]} cm\n${p}`);
    return `${add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE.join(' ')}]/Resources<</Font<<${fonts}>>/XObject<<${signs}>>>>/Contents ${body} 0 R>>`)} 0 R`;
  });
  objects[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`;
  const units = Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  const info = add(`<</Title<feff${units}>/Producer(Melodia)>>`);
  let file = '%PDF-1.4\n';
  const starts = objects.map((text, i) => { const at = file.length; file += `${i + 1} 0 obj\n${text}\nendobj\n`; return at; }), table = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objects.length + 1}/Root 1 0 R/Info ${info} 0 R>>\nstartxref\n${table}\n%%EOF\n`;
  return Uint8Array.from(file, c => c.charCodeAt(0));
}
