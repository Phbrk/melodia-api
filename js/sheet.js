// Une partition où chaque note porte ce qu'on veut en dessous : le trou d'un harmonica, un doigté, des paroles.
// Ce qui est sous la portée reste de vrais éléments de la page, fournis par l'appli : ils se touchent et s'allument comme ailleurs.
// Les couleurs suivent la page : `--m-ink` (notes), `--m-line` (portée), `--m-wrong` (mesures fausses).
import { RESTS, STEM, engrave, f, glyph } from './engrave.js';
import { FLAGS, cutBars } from './figures.js';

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

  function redraw() {
    const width = box.clientWidth;
    if (!width) return;
    // La page ne doit pas sauter pendant que la partition est démontée.
    const hold = box.style.minHeight;
    if (box.childElementCount) box.style.minHeight = box.offsetHeight + 'px';
    seen = width;
    // Mesurer d'abord ce qui va sous les notes, tout ensemble.
    stage.replaceChildren(...bars.flatMap(b => b.items.map(it => { it.el.style.width = it.el.style.paddingLeft = it.el.style.marginLeft = ''; return it.el; })));
    box.replaceChildren(stage);
    for (const b of bars) for (const it of b.items) {
      it.tile = it.first && it.el.firstElementChild?.offsetWidth || 0;
      it.wide = it.first && !it.rest ? it.el.offsetWidth : 0;
    }
    const page = document.createDocumentFragment();
    for (const { title, cols, svg, height } of engrave(notes, bars, { width, k: scale, meter, tempo, marks })) {
      if (title) page.append(title);
      const el = document.createElement('div'); el.className = 'm-system';
      let flow = 0;                                            // où finit la colonne d'avant
      for (const it of cols) {
        Object.assign(it.el.style, { marginLeft: f(it.left - flow) + 'px', paddingLeft: f(Math.max(0, it.x - it.tile / 2)) + 'px', width: f(it.room) + 'px' });
        flow = it.left + it.room;
      }
      el.style.paddingTop = f(height) + 'px';
      el.innerHTML = svg;
      el.append(...cols.map(it => it.el));
      page.append(el);
    }
    box.replaceChildren(page);
    box.style.minHeight = hold;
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
