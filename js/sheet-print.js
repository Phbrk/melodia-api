// Une partition avec autre chose sous les notes (trous d'harmonica, doigtés, paroles), en PDF sur des pages A4.
// Le même dessin que `sheet.js`. Un fichier texte peut voyager dans le PDF, pour que l'appli qui l'a fait le rouvre à l'identique.
import { engrave } from './engrave.js';
import { cutBars } from './figures.js';
import { EDGE, PAGE, f, pdfFile, translate, widthOf, wrapTo, write } from './pdf-file.js';

const ROOM = PAGE[0] - 2 * EDGE, SCALE = .62, END = PAGE[1] - EDGE - 6;   // points par unité de portée : une portée fait 9 mm de haut
const TILE = 12, BOX = 18, SUNG = 10;                          // ce qui est sous une note, son cadre, les paroles
const clean = text => String(text ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
const rgb = (color, how) => color.map(v => f(v / 255)).join(' ') + ` ${how} `;

const tileWidth = l => !l ? 0 : l.ink || l.fill || l.line ? Math.max(BOX + 2, widthOf(l.text, TILE) + 9) : widthOf(l.text, TILE);
/** Une étiquette centrée en `x`, dont le haut est en `y`. Sans couleur, c'est un signe seul, sans cadre. */
function tile(l, x, y) {
  const w = tileWidth(l), left = x - w / 2, r = 4, c = r * .4477, right = left + w, low = y + BOX;
  let o = '';
  if (l.fill || l.line) {
    const box = `${f(left + r)} ${f(y)} m ${f(right - r)} ${f(y)} l ${f(right - c)} ${f(y)} ${f(right)} ${f(y + c)} ${f(right)} ${f(y + r)} c ${f(right)} ${f(low - r)} l ${f(right)} ${f(low - c)} ${f(right - c)} ${f(low)} ${f(right - r)} ${f(low)} c `
      + `${f(left + r)} ${f(low)} l ${f(left + c)} ${f(low)} ${f(left)} ${f(low - c)} ${f(left)} ${f(low - r)} c ${f(left)} ${f(y + r)} l ${f(left)} ${f(y + c)} ${f(left + c)} ${f(y)} ${f(left + r)} ${f(y)} c h`;
    o = `q ${l.fill ? rgb(l.fill, 'rg') : ''}${l.line ? rgb(l.line, 'RG') + '1.1 w ' : ''}${box} ${l.fill && l.line ? 'B' : l.fill ? 'f' : 'S'} Q\n`;
  }
  return o + (l.ink ? rgb(l.ink, 'rg') : '') + write(l.text, x - widthOf(l.text, TILE) / 2, y + BOX / 2 + 4.3, TILE) + (l.ink ? '0 g\n' : '');
}

/**
 * Rend le PDF (Uint8Array).
 * `title`, `lines` (sous le titre), `memo` (un texte libre), `legend` : [{label, text}], `footer` : une ligne au bas de chaque page.
 * `notes` : {pitches, ticks, bar, line} comme pour `showSheet`, avec `label` {text, fill, line, ink} (couleurs [r, v, b]) et `under`, les paroles.
 * `heads` : [{text, strong}], les titres et textes à écrire devant la note. `tail` : les mêmes, à la fin.
 * Sans `meter`, il n'y a pas de portée : les étiquettes se suivent, une ligne par `line`, et une note sans `label` est un espace.
 * `file` : {name, text}, le fichier texte à joindre. `attachedFiles` (`sheet-photo.js`) le retrouve.
 */
export function sheetPdf({ title, lines = [], memo = '', legend = [], notes, meter = null, tempo, tail = [], footer = '', file = null, producer }) {
  const pages = [], name = clean(title);
  let y = EDGE, o = '';
  const turn = room => { if (y + room > END && y > EDGE) { pages.push(o); o = ''; y = EDGE; } };
  const text = (value, size, font = 'R', after = 0) => {
    for (const line of wrapTo(clean(value), ROOM, size, font)) { turn(size * 1.35); y += size * 1.35; o += write(line, EDGE, y - size * .25, size, font); }
    y += after;
  };
  text(name, name.length <= 35 ? 20 : 15, 'B', 2);
  for (const line of lines) if (clean(line)) text(line, 10.5);
  if (clean(memo)) { y += 4; for (const line of String(memo).split('\n')) if (clean(line)) text(line, 10); }
  if (legend.length) {
    let x = EDGE;
    y += 8;
    for (const { label, text: what } of legend) {
      const w = tileWidth(label), all = w + 5 + widthOf(what, 10, 'R');
      if (x > EDGE && x + all > EDGE + ROOM) { x = EDGE; y += BOX + 5; }
      o += tile(label, x + w / 2, y) + write(what, x + w + 5, y + BOX / 2 + 3.5, 10, 'R');
      x += all + 16;
    }
    y += BOX;
  }
  y += 12;

  const sizeOf = h => h.strong ? 13 : 10.5;
  const headsRoom = heads => (heads ?? []).reduce((s, h) => s + wrapTo(clean(h.text), ROOM, sizeOf(h), h.strong ? 'B' : 'R').length * sizeOf(h) * 1.35 + 5, 0);
  const writeHeads = heads => { for (const h of heads ?? []) text(h.text, sizeOf(h), h.strong ? 'B' : 'R', 5); };
  const wide = n => Math.max(tileWidth(n.label), widthOf(clean(n.under), SUNG, 'R'));
  const below = (n, x) => (n.label ? tile(n.label, x, y) : '') + (clean(n.under) ? write(clean(n.under), x - widthOf(clean(n.under), SUNG, 'R') / 2, y + BOX + 11, SUNG, 'R') : '');
  const deep = list => BOX + (list.some(n => clean(n.under)) ? 16 : 0);

  if (meter) {
    const bars = cutBars(notes.map(n => ({ ...n, title: !!n.heads })), meter);
    for (const b of bars) for (const it of b.items) {
      const n = notes[it.index];
      it.rest = !n.pitches.length;
      it.tile = it.wide = it.first && !it.rest ? wide(n) / SCALE : 0;
    }
    const staff = notes.map(n => ({ pitches: n.pitches, title: n.heads }));
    for (const row of engrave(staff, bars, { width: ROOM / SCALE, meter, tempo })) {
      const own = row.cols.filter(it => it.first && !it.rest), tall = row.height * SCALE, under = deep(own.map(it => notes[it.index]));
      turn(headsRoom(row.title) + tall + under);
      writeHeads(row.title);
      const up = +row.svg.match(/viewBox="0 (-?[\d.]+)/)[1];
      o += `q ${SCALE} 0 0 ${SCALE} ${EDGE} ${f(y - up * SCALE)} cm\n${translate(row.svg)}Q\n`;
      y += tall;
      for (const it of own) o += below(notes[it.index], EDGE + (it.left + it.x) * SCALE);
      y += under + 12;
    }
  } else {
    const rows = [];
    for (const n of notes) {
      const w = (n.label ? wide(n) : 4) + 6;
      if (!rows.length || n.line || n.heads || rows.at(-1).w + w > ROOM) rows.push({ heads: n.heads, notes: [], w: 0 });
      const row = rows.at(-1);
      row.notes.push({ n, x: row.w + w / 2 }); row.w += w;
    }
    for (const row of rows) {
      const under = deep(row.notes.map(({ n }) => n));
      turn(headsRoom(row.heads) + under);
      writeHeads(row.heads);
      for (const { n, x } of row.notes) o += below(n, EDGE + x);
      y += under + 10;
    }
  }
  for (const h of tail) { turn(headsRoom([h])); writeHeads([h]); }
  pages.push(o);
  pages.forEach((_, i) => {
    const line = [clean(footer), pages.length > 1 ? `${i + 1} / ${pages.length}` : ''].filter(Boolean).join(' · ');
    if (line) pages[i] += `.4 g ${write(line, (PAGE[0] - widthOf(line, 8.5, 'R')) / 2, PAGE[1] - 24, 8.5, 'R')}0 g\n`;
  });
  return pdfFile(pages, { title: name, producer, file });
}
