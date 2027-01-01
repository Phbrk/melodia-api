// Partition dessinée ici même, pour essayer la lecture d'une photo sans garder d'image dans le dépôt.
import { resize } from '../js/omr.js';

const SP = 16, LEFT = 60, WIDE = 800;
/**
 * `lines` : par portée, une suite de degrés (0 : ligne du bas), '|' pour une barre, '_' pour un vide. Une note peut aussi être
 * `tie` sur une note : un arc jusqu'à la suivante, ou jusqu'au bout de la portée pour la dernière ; `round` : un demi-cercle.
 * {s, kind: 'half', dot, tie, under: [degrés plus graves du même accord]} ou {beam: [degrés], two} ; un silence, {rest: 'half'|'whole'}.
 * 'fa' en tête de portée et 'sol' plus loin : des clés grossières, de la bonne taille. `small` : l'image réduite d'autant, aux lignes pâles.
 * `thin` : des lignes deux fois plus fines. 'dièses' en tête de portée : une armure de fa dièse et do dièse. kind: 'whole' : une ronde.
 */
export function draw(lines, { tilt = 0, shade = 0, small = 1, thin = false } = {}) {
  const w = WIDE + 2 * LEFT, h = 160 + lines.length * 220, ink = new Uint8Array(w * h);
  const dot = (x, y, v = 1) => { x = Math.round(x); y = Math.round(y + (x - w / 2) * tilt); if (x >= 0 && y >= 0 && x < w && y < h) ink[y * w + x] = v; };
  const box = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) dot(x, y); };
  const oval = (x, y, k = 1, v = 1) => {
    for (let b = -SP; b <= SP; b++) for (let a = -SP; a <= SP; a++) {
      const u = a * .94 - b * .34, t = a * .34 + b * .94;
      if ((u / (SP * .62)) ** 2 + (t / (SP * .43)) ** 2 <= k) dot(x + a, y + b, v);
    }
  };
  const at = lines.map((line, i) => {
    const low = 200 + i * 220, seen = [];
    for (let k = 0; k < 5; k++) box(LEFT, low - k * SP - 1, LEFT + WIDE, low - k * SP + !thin);
    box(LEFT + WIDE - 3, low - 4 * SP, LEFT + WIDE, low);
    let x = LEFT + 130, from = null;
    // Un arc fin aux bouts et plus épais au milieu, du côté opposé à la hampe.
    const arc = (x1, y1, end = .5) => {
      const k = from.up ? -1 : 1, x0 = from.x + SP * .5, r = x1 - SP * end;
      for (let a = x0; a <= r; a += .5) {
        const t = (a - x0) / (r - x0), e = 1 - (2 * t - 1) ** 2, c = from.y + (y1 - from.y) * t + k * SP * (from.round ? .35 + Math.sqrt(e) : .75 + .6 * e);
        for (let v = -.6 - 1.2 * e; v <= .6 + 1.2 * e; v += .5) dot(a, c + v);
      }
      from = null;
    };
    for (const s of line) {
      if (s === '|') { box(x, low - 4 * SP, x + 3, low); x += 45; continue; }
      if (s === '_') { x += 50; continue; }
      if (s === 'fa') { box(LEFT + 25, low - 4 * SP, LEFT + 55, low - 1.2 * SP); continue; }
      if (s === 'dièses') {
        [8, 5].forEach((d, i) => { const a = LEFT + 62 + i * 18, b = low - d * SP / 2; box(a, b - 20, a + 2, b + 22); box(a + 7, b - 22, a + 9, b + 20); for (const y of [-9, 5]) box(a - 4, b + y, a + 13, b + y + 5); });
        continue;
      }
      if (s === 'sol') { box(x, low - 4.8 * SP, x + 27, low); x += 45; continue; }
      if (s.rest) { const top = low - (s.rest === 'whole' ? 3 : 2.5) * SP; box(x - 10, top, x + 10, top + SP / 2); x += 50; continue; }
      if (s.beam) {
        const y = d => low - d * SP / 2, tip = Math.max(...s.beam.map(y)) + 3.5 * SP, from = x;
        for (const d of s.beam) { oval(x, y(d)); box(x - 9, y(d), x - 7, tip); seen.push(d); x += 36; }
        for (let k = 0; k <= !!s.two; k++) box(from - 9, tip - k * 12 - 8, x - 36 - 7, tip - k * 12);
        x += 14; continue;
      }
      const note = s.s === undefined ? { s } : s, y = low - note.s * SP / 2;
      if (from) arc(x, y);
      if (note.tie) from = { x, y, up: note.s >= 4, round: note.round };
      oval(x, y);
      if (note.kind === 'half') oval(x, y, .3, 0);
      if (note.kind === 'whole') { for (const d of [note.s, ...note.under ?? []]) { const v = low - d * SP / 2; for (const k of [-4, 0, 4]) oval(x + k, v); oval(x, v, .3, 0); } seen.push(note.s); x += 50; continue; }
      if (note.s >= 4) box(x - 9, y, x - 7, low - Math.min(note.s, ...note.under ?? []) * SP / 2 + 3.5 * SP); else box(x + 7, y - 3.5 * SP, x + 9, y);
      for (const u of note.under ?? []) { oval(x, low - u * SP / 2); if (note.kind === 'half') oval(x, low - u * SP / 2, .3, 0); }
      if (note.dot) box(x + 18, y - (note.s % 2 ? 3 : 11), x + 24, y + (note.s % 2 ? 3 : -5));
      seen.push(note.s); x += 50;
    }
    if (from) arc(LEFT + WIDE, from.y, .2);
    return seen;
  });
  // Papier gris, plus sombre d'un côté si `shade`.
  const data = Uint8Array.from(ink, (v, i) => (v ? 40 : 235) * (1 - shade * (i % w) / w));
  return { image: small === 1 ? { data, w, h } : resize({ data, w, h }, small), at };
}
