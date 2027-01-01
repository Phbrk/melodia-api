// La partition en PDF, sur des pages A4 prêtes à imprimer.
import { EDGE, PAGE, circle, f, pdfFile, place, translate, wrapTo, write } from './pdf-file.js';
import { audible } from './score.js';
import { systems } from './staff.js';

const ROOM = PAGE[0] - 2 * EDGE, WIDTH = 900, SCALE = ROOM / (WIDTH + 4);   // une portée fait 8 mm de haut

/** Partition au format PDF (Uint8Array). `view` : voir `staves` ; `names` : voir `toSvg`. */
export function toPdf(edited, { view = 'melody', names = {} } = {}) {
  const song = audible(edited), title = String(song.title).normalize('NFC').replace(/\s+/g, ' ').trim(), big = title.length <= 35;
  const pages = [];
  let y = EDGE, o = '';
  for (const line of wrapTo(title, ROOM, big ? 20 : 14)) { y += big ? 20 : 16; o += write(line, EDGE, y, big ? 20 : 14); }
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
  return pdfFile(pages, { title });
}
