// Écrire un fichier PDF à la main, sans dépendance : des traits et des textes, donc net à toute taille.
import { GLYPHS } from './glyphs.js';

export const PAGE = [595, 842], EDGE = 42;                       // une page A4 et sa marge, en points
export const f = n => String(+n.toFixed(2));
// Les signes que les polices de tout lecteur PDF connaissent en plus du latin courant, et les plus proches pour ceux qu'elles n'ont pas.
const EXTRA = { '−': 150, '♭': 98, '♯': 35, '€': 128, '‚': 130, '„': 132, '…': 133, 'Š': 138, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '™': 153, 'š': 154, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
const code = c => { const n = c.codePointAt(0); return EXTRA[c] ?? (n >= 32 && n < 127 || n >= 160 && n < 256 ? n : null); };
const bytes = text => [...text].map(c => code(c) ?? code(c.normalize('NFD')[0]) ?? 63);
const words = text => `(${bytes(text).map(n => n < 127 && !'()\\'.includes(String.fromCharCode(n)) ? String.fromCharCode(n) : '\\' + n.toString(8).padStart(3, '0')).join('')})`;
export const write = (text, x, y, size, font = 'B') => `BT /${font} ${f(size)} Tf 1 0 0 -1 ${f(x)} ${f(y)} Tm ${words(text)} Tj ET\n`;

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

// Les traits de `staff.js`, puis ceux de `engrave.js`.
const PEN = { ligne: .9, hampe: 1.3, barre: 5, fin: 4, liaison: 1.5, li: .9, st: 1.3, be: 5, tie: 1.5 }, NAMES = new Map(Object.entries(GLYPHS).map(([name, d]) => [d, name]));
export const place = (name, x, y, size = 1) => `q ${f(size)} 0 0 ${f(size)} ${f(x)} ${f(y)} cm /${name} Do Q\n`;
export const circle = (x, y, r) => {
  const c = r * .5523;
  return `${f(x + r)} ${f(y)} m ${[[r, c, c, r, 0, r], [-c, r, -r, c, -r, 0], [-r, -c, -c, -r, 0, -r], [c, -r, r, -c, r, 0]].map(p => p.map((v, i) => f(v + (i % 2 ? y : x))).join(' ') + ' c').join(' ')} f\n`;
};

/** Le dessin de `staff.js` ou de `engrave.js`, en PDF. Il ne contient que des tracés, des points, des textes et des groupes. */
export function translate(svg) {
  let o = '';
  const groups = [];
  for (const [, tag, list = '', text] of svg.matchAll(/<(path|circle|text|g|\/g)(?: ([^>]*?))?\/?>([^<]*)/g)) {
    if (tag === '/g') { o += groups.pop(); continue; }
    const a = Object.fromEntries([...list.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
    if (tag === 'g') {
      const [x, y, size = 1] = a.transform?.match(/-?[\d.]+/g) ?? [];
      if (x) o += `q ${size} 0 0 ${size} ${x} ${y} cm\n`;
      groups.push(x ? 'Q\n' : '');
    } else if (tag === 'circle') o += circle(+a.cx, +a.cy, +a.r);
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

// Largeurs de Helvetica pour les signes 32 à 255, en millièmes, trois chiffres hexadécimaux chacune.
const WIDTHS = {
  R: '11611616322c22c37929b0bf14d14d18524811614d11611622c22c22c22c22c22c22c22c22c22c11611624824824822c3f729b29b2d22d229b26330a2d21161f429b22c3412d230a29b30a2d229b2632d229b3b029b29b2631161161161d522c14d22c22c1f422c22c11622c22c0de0de1f40de34122c22c22c22c14d1f411622c1f42d21f41f41f414e10414e24815e22c15e0de22c14d3e822c22c14d3e829b14d3e815e26315e15e0de0de14d14d15e22c3e814d3e81f414d3b015e1f429b11614d22c22c22c22c10422c14d2e117222c24814d2e114d19024814d14d14d22c21911614d14d16d22c34234234226329b29b29b29b29b29b3e82d229b29b29b29b1161161161162d22d230a30a30a30a30a24830a2d22d22d22d229b29b26322c22c22c22c22c22c3791f422c22c22c22c11611611611622c22c22c22c22c22c22c24826322c22c22c22c1f422c1f4',
  B: '11614d1da22c22c3792d20ee14d14d18524811614d11611622c22c22c22c22c22c22c22c22c22c14d14d2482482482633cf2d22d22d22d229b26330a2d211622c2d22633412d230a29b30a2d229b2632d229b3b029b29b26314d11614d24822c14d22c26322c26322c14d26326311611622c11637926326326326318522c14d26322c30a22c22c1f418511818524815e22c15e11622c1f43e822c22c14d3e829b14d3e815e26315e15e1161161f41f415e22c3e814d3e822c14d3b015e1f429b11614d22c22c22c22c11822c14d2e117222c24814d2e114d19024814d14d14d26322c11614d14d16d22c3423423422632d22d22d22d22d22d23e82d229b29b29b29b1161161161162d22d230a30a30a30a30a24830a2d22d22d22d229b29b26322c22c22c22c22c22c37922c22c22c22c22c11611611611626326326326326326326324826326326326326322c26322c',
};
/** Largeur d'un texte, en points. `font` : B (gras) ou R. */
export const widthOf = (text, size, font = 'B') => bytes(text).reduce((s, n) => s + parseInt(WIDTHS[font].substr((n - 32) * 3, 3), 16), 0) * size / 1000;

/** Coupe un texte en lignes qui tiennent dans `room` points, entre deux mots si possible. */
export function wrapTo(text, room, size, font = 'B') {
  const lines = [''], fits = t => widthOf(t, size, font) <= room;
  for (let word of text.split(/\s+/).filter(Boolean)) {
    if (lines.at(-1) && !fits(`${lines.at(-1)} ${word}`)) lines.push('');
    while (!lines.at(-1) && !fits(word)) {
      const all = [...word];
      let n = all.length;
      while (n > 1 && !fits(all.slice(0, n).join(''))) n--;
      lines[lines.length - 1] = all.slice(0, n).join('');
      lines.push(''); word = all.slice(n).join('');
    }
    lines[lines.length - 1] += (lines.at(-1) && ' ') + word;
  }
  return lines;
}

const hex = text => `<feff${Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, '0')).join('')}>`;
const utf8 = text => Array.from(new TextEncoder().encode(text), n => String.fromCharCode(n)).join('');

/**
 * Le fichier : des objets numérotés, puis la table qui dit où chacun commence. `pages` : le dessin de chacune, `y` vers le bas.
 * `file` : {name, text}, un fichier texte joint au PDF, que `attachedFiles` (`sheet-photo.js`) retrouve tel quel.
 */
export function pdfFile(pages, { title, producer = 'Melodia', file = null }) {
  const objects = [null, null], add = text => objects.push(text), stream = (head, body) => add(`<<${head}/Length ${body.length}>>\nstream\n${body}\nendstream`);
  const font = name => `${add(`<</Type/Font/Subtype/Type1/BaseFont/${name}/Encoding/WinAnsiEncoding>>`)} 0 R`;
  const fonts = `/B ${font('Helvetica-Bold')}/R ${font('Helvetica')}`, used = Object.keys(GLYPHS).filter(name => pages.some(p => p.includes(`/${name} Do`)));
  const signs = used.map(name => `/${name} ${stream('/Type/XObject/Subtype/Form/BBox[-60 -60 60 60]', path(GLYPHS[name]) + 'f')} 0 R`).join('');
  const kids = pages.map(p => {
    const body = stream('', `1 0 0 -1 0 ${PAGE[1]} cm\n${p}`);
    return `${add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE.join(' ')}]/Resources<</Font<<${fonts}>>/XObject<<${signs}>>>>/Contents ${body} 0 R>>`)} 0 R`;
  });
  objects[1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.join(' ')}]>>`;
  let joined = '';
  if (file) {
    const body = stream('/Type/EmbeddedFile/Subtype/text#2Fplain', utf8(file.text)), name = hex(file.name);
    const spec = add(`<</Type/Filespec/F${name}/UF${name}/AFRelationship/Data/EF<</F ${body} 0 R/UF ${body} 0 R>>>>`);
    joined = `/Names<</EmbeddedFiles<</Names[${name} ${spec} 0 R]>>>>/AF[${spec} 0 R]`;
  }
  objects[0] = `<</Type/Catalog/Pages 2 0 R${joined}>>`;
  const info = add(`<</Title${hex(title)}/Producer(${producer})>>`);
  let out = '%PDF-1.7\n';
  const starts = objects.map((text, i) => { const at = out.length; out += `${i + 1} 0 obj\n${text}\nendobj\n`; return at; }), table = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objects.length + 1}/Root 1 0 R/Info ${info} 0 R>>\nstartxref\n${table}\n%%EOF\n`;
  return Uint8Array.from(out, c => c.charCodeAt(0));
}
