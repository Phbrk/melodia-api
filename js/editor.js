// L'éditeur de partition : écouter la mélodie, suivre la note jouée, la corriger. Il se pose dans n'importe quelle page.
// Ses couleurs sont des variables CSS (`--m-…`, voir STYLE), pour prendre le thème de la page.
import { play, sound } from './browser.js';
import { changeNote, moveOnStaff, muteNote, noteName, removeNote, replaceBar, toSvg } from './melodia.js';

const TEXTS = {
  fr: {
    letters: { C: 'Do', D: 'Ré', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' },
    shown: 'Partition affichée', melody: 'Mélodie', piano: 'Piano', tracks: 'Toutes les pistes',
    help: {
      melody: 'Touche une note pour la choisir, puis glisse-la vers le haut ou le bas.',
      piano: 'La mélodie à droite, les accords à gauche. Touche une note de la mélodie, puis glisse-la vers le haut ou le bas.',
      tracks: 'Une mesure de la mélodie est fausse ? Touche la même mesure sur une autre piste : elle prend sa place.',
    },
    names: { piano: { melody: 'Main droite', left: 'Main gauche' }, tracks: { melody: 'Mélodie', detail: 'Tout le détail', low: 'Voix du dessous', bass: 'Basse', voice: 'Voix' } },
    play: 'Lecture', pause: 'Pause', step: 'Pas à pas', heard: 'Piste à jouer', heardNames: { melody: 'la mélodie', detail: 'tout le détail', low: 'la voix du dessous', bass: 'la basse', voice: 'la voix' },
    undo: 'Annuler', previous: 'Note précédente', next: 'Note suivante', mute: 'Muette', remove: 'Supprimer', half: '½ ton', octave: 'octave',
  },
  en: {
    letters: { C: 'C', D: 'D', E: 'E', F: 'F', G: 'G', A: 'A', B: 'B' },
    shown: 'Score shown', melody: 'Melody', piano: 'Piano', tracks: 'All tracks',
    help: {
      melody: 'Tap a note to select it, then drag it up or down.',
      piano: 'Melody in the right hand, chords in the left. Tap a melody note, then drag it up or down.',
      tracks: 'Is a bar of the melody wrong? Tap the same bar on another track to use it instead.',
    },
    names: { piano: { melody: 'Right hand', left: 'Left hand' }, tracks: { melody: 'Melody', detail: 'Full detail', low: 'Lower voice', bass: 'Bass', voice: 'Vocals' } },
    play: 'Play', pause: 'Pause', step: 'Step by step', heard: 'Track to play', heardNames: { melody: 'the melody', detail: 'full detail', low: 'the lower voice', bass: 'the bass', voice: 'the vocals' },
    undo: 'Undo', previous: 'Previous note', next: 'Next note', mute: 'Mute', remove: 'Delete', half: '½ step', octave: 'octave',
  },
};

const STYLE = `
.m-editor { --ink: var(--m-ink, #a4b0c8); --staff: var(--m-staff, #c3cde0); --line: var(--m-line, #7a86a3); --dim: var(--m-dim, #8b97b2); --bg: var(--m-bg, #1a1e2d); --panel: var(--m-panel, #252b3e);
  --edge: var(--m-edge, #4c8f9d); --button: var(--m-button, #8fbfc9); --main: var(--m-main, #b9ae5e); --main-edge: var(--m-main-edge, var(--main)); --on-main: var(--m-on-main, #20243a); --chosen: var(--m-chosen, #ff7fa8); --played: var(--m-played, #fcee0a); --chord: var(--m-chord, #63b3c0); --corner: var(--m-corner, 0px); }
.m-editor [hidden] { display: none !important; }
.m-editor :is(button, select) { box-sizing: border-box; font: inherit; font-weight: 700; color: var(--button); background: none; border: 2px solid var(--edge); border-radius: var(--corner); padding: .4rem .9rem; min-height: 2.75rem; cursor: pointer; touch-action: manipulation; }
.m-editor select { background: var(--panel); font-weight: 500; }
.m-editor .m-views { display: flex; margin-top: 1rem; padding: 3px; background: var(--panel); border-radius: var(--corner); }
.m-editor .m-views button { flex: 1 1 auto; min-height: 2.6rem; padding: .25rem .5rem; border: 0; color: var(--ink); font-weight: 500; }
.m-editor .m-views [aria-pressed="true"] { background: var(--ink); color: var(--bg); font-weight: 700; }
.m-editor .m-help { margin: .25rem 0 0; color: var(--dim); }
.m-editor .m-bar { position: sticky; top: var(--m-top, 0px); z-index: 1; margin: .5rem -1rem 0; padding: .5rem 1rem; background: var(--bg); border-bottom: 1px solid var(--line); }
.m-editor .m-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
.m-editor .m-play { display: inline-flex; align-items: center; gap: .5rem; min-width: 7rem; background: var(--main); border-color: var(--main-edge); color: var(--on-main); clip-path: var(--m-cut, none); }
.m-editor :is(.m-step, .m-mute)[aria-pressed="true"] { background: var(--button); color: var(--bg); }
.m-editor .m-fix { display: grid; gap: .4rem; margin-top: .5rem; padding-top: .5rem; border-top: 2px solid var(--chosen); }
.m-editor .m-row { display: flex; gap: .4rem; }
.m-editor .m-row button { flex: 1 1 auto; padding-inline: .2rem; font-size: clamp(.8rem, 3.9vw, 1em); white-space: nowrap; }
.m-editor .m-row :is(.m-mute, .m-remove) { flex-grow: 1.6; }
.m-editor .m-note { flex: 0 0 2.6em; align-self: center; text-align: center; font-weight: 700; font-size: 1.2em; color: var(--chosen); }
.m-editor .m-remove { border-color: var(--chosen); color: var(--chosen); }
.m-editor .m-score { margin: 1rem 0; color: var(--staff); user-select: none; -webkit-user-select: none; }
.m-editor .m-score svg { display: block; width: 100%; height: auto; }
.m-editor .m-score .ligne { stroke: var(--line); }
.m-editor .m-score text { font-family: inherit; font-weight: 700; font-size: 16px; fill: var(--chord); }
.m-editor .m-score .piste { font-weight: 500; font-size: 13px; fill: var(--ink); opacity: 1; }
.m-editor .zone { cursor: pointer; }
.m-editor .zone[data-note] { cursor: ns-resize; }
.m-editor .zone.m-held { fill: color-mix(in srgb, var(--chosen) 22%, transparent); stroke: transparent; stroke-width: 14; pointer-events: all; }
.m-editor .zone:is([data-track="melody"], [data-track="left"]) { cursor: default; }
.m-editor :is(.m-chosen, .m-played) { fill: var(--tint); stroke: var(--tint); stroke-width: 2.5; }
.m-editor .m-chosen { --tint: var(--chosen); }
.m-editor .m-played { --tint: var(--played); }
@media (max-height: 480px) and (min-width: 600px) { .m-editor .m-fix { grid-template-columns: 1fr 1fr; } }
@media (hover: hover) { .m-editor .zone[data-note]:not(.m-held):hover, .m-editor .zone:is([data-track="detail"], [data-track="low"], [data-track="bass"], [data-track="voice"]):hover { fill: color-mix(in srgb, var(--chord) 18%, transparent); } }`;

const signs = text => text.replace('#', '♯').replace('b', '♭');
/** Le nom d'une note sans son octave, dans la langue : « Fa♯ », « F♯ ». */
export function spokenNote(midi, fifths, lang = 'fr') {
  const [letter, ...rest] = noteName(midi, fifths, false);
  return TEXTS[lang].letters[letter] + signs(rest.join(''));
}

const PLAY = 'M4 2v12l10-6z', PAUSE = 'M3 2h4v12H3zM9 2h4v12H9z';

/**
 * Pose l'éditeur dans `box`. `lang` : 'fr' ou 'en'. `views` : les vues proposées. `onChange(song)` est appelé à chaque morceau
 * ouvert, corrigé ou rétabli. Rend {open(song), stop(), close(), song, view} : `stop` arrête la lecture, `close` retire l'éditeur.
 */
export function createEditor(box, { lang = 'fr', views = ['melody', 'piano', 'tracks'], onChange = () => {} } = {}) {
  const T = TEXTS[lang] ?? TEXTS.fr, root = document.createElement('div'), life = new AbortController();
  root.className = 'm-editor';
  root.innerHTML = `<style>${STYLE}</style>
    <div class="m-views" role="group" aria-label="${T.shown}"${views.length < 2 ? ' hidden' : ''}>${views.map(v => `<button data-view="${v}" type="button">${T[v]}</button>`).join('')}</div>
    <p class="m-help"></p>
    <div class="m-bar">
      <div class="m-actions">
        <button class="m-play" type="button"><svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="${PLAY}"/></svg> <span>${T.play}</span></button>
        <button class="m-step" type="button" aria-pressed="false">${T.step}</button>
        <select class="m-heard" aria-label="${T.heard}" hidden>${Object.entries(T.heardNames).map(([id, name]) => `<option value="${id}">${name}</option>`).join('')}</select>
        <button class="m-undo" type="button" hidden>${T.undo}</button>
      </div>
      <div class="m-fix" hidden>
        <div class="m-row">
          <button data-step="-1" type="button" aria-label="${T.previous}">←</button>
          <b class="m-note" aria-live="polite"></b>
          <button data-step="1" type="button" aria-label="${T.next}">→</button>
          <button class="m-mute" type="button" aria-pressed="false">${T.mute}</button>
          <button class="m-remove" type="button">${T.remove}</button>
        </div>
        <div class="m-row">${[[-1, `− ${T.half}`], [1, `+ ${T.half}`], [-12, `− ${T.octave}`], [12, `+ ${T.octave}`]].map(([n, name]) => `<button data-shift="${n}" type="button">${name}</button>`).join('')}</div>
      </div>
    </div>
    <div class="m-score"></div>`;
  box.replaceChildren(root);
  const $ = name => root.querySelector(`.m-${name}`), score = $('score');
  let song = null, silence = null, view = views[0], chosen = null, place = null, before = [];

  function show() {
    score.innerHTML = toSvg(song, { view, touch: true, names: T.names[view], width: Math.max(360, Math.min(860, score.clientWidth)) });
    for (const b of root.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === view);
    $('help').textContent = T.help[view];
    $('heard').hidden = view !== 'tracks';
    for (const o of $('heard').options) o.hidden = o.disabled = o.value !== 'melody' && !song.tracks?.some(t => t.id === o.value);
    $('undo').hidden = !before.length;
    mark();
  }
  for (const b of root.querySelectorAll('[data-view]')) b.onclick = () => { view = b.dataset.view; show(); };

  const heads = (track, note = null) => score.querySelectorAll(`[data-of="${track}"]${note === null ? '' : `[data-head="${note}"]`}`);

  /** Met en avant la note choisie et affiche de quoi la changer. */
  function mark() {
    for (const g of heads('melody')) g.classList.toggle('m-chosen', +g.dataset.head === chosen);
    for (const zone of score.querySelectorAll('[data-note]')) {
      zone.classList.toggle('m-held', +zone.dataset.note === chosen);
      if (+zone.dataset.note === chosen) zone.parentNode.append(zone);      // au-dessus de ses voisines
    }
    // Les commandes s'ouvrent au-dessus de la partition : la page défile d'autant, pour que la note reste sous le doigt.
    const top = score.getBoundingClientRect().top;
    $('fix').hidden = chosen === null;
    $('step').setAttribute('aria-pressed', chosen !== null);
    if (chosen !== null) {
      $('note').textContent = spokenNote(song.notes[chosen].midi, song.key.fifths, lang);
      $('mute').setAttribute('aria-pressed', !!song.notes[chosen].muted);
    }
    scrollBy({ top: score.getBoundingClientRect().top - top, behavior: 'instant' });
  }
  function edit(next, keep = null) {
    silence?.();
    before.push(song);
    song = { ...next, title: song.title };
    chosen = keep;
    show();
    onChange(song);
  }

  // Glisser une note : au doigt, seulement celle qui est choisie, pour que la page continue de défiler ailleurs.
  let drag = null, dragged = false;
  score.onpointerdown = e => {
    const { note } = e.target.dataset;
    dragged = false;
    if (drag || !e.isPrimary || e.button || note === undefined || (e.pointerType !== 'mouse' && +note !== chosen)) return;
    const unit = 5 * score.firstElementChild.getScreenCTM().a;
    drag = { id: e.pointerId, note: +note, from: e.clientY, unit, size: Math.max(7, unit), steps: 0, midi: song.notes[note].midi };
  };
  score.onpointermove = e => {
    if (e.pointerId !== drag?.id) return;
    const steps = Math.round((drag.from - e.clientY) / drag.size), midi = moveOnStaff(song.notes[drag.note].midi, steps, song.key.fifths);
    if (steps === drag.steps || midi < 36 || midi > 96) return;
    if (!dragged) { silence?.(); dragged = true; chosen = drag.note; mark(); score.setPointerCapture(e.pointerId); }
    Object.assign(drag, { steps, midi });
    for (const g of heads('melody', drag.note)) g.setAttribute('transform', `translate(0 ${-5 * steps})`);
    $('note').textContent = spokenNote(midi, song.key.fifths, lang);
    sound(midi);
  };
  // Tant qu'une note est tenue, le doigt ne fait pas défiler la page.
  score.addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });
  score.onpointerup = e => {
    if (e.pointerId !== drag?.id) return;
    const { note, midi, steps } = drag;
    drag = null;
    if (steps) edit(changeNote(song, note, midi - song.notes[note].midi), note); else if (dragged) mark();
  };
  score.onpointercancel = e => { if (e.pointerId === drag?.id) { drag = null; show(); } };

  score.onclick = e => {
    if (dragged) { dragged = false; return; }
    const { note, bar, track } = e.target.dataset;
    if (note !== undefined) {
      if (+note === chosen) { chosen = null; mark(); } else choose(+note);
    }
    else if (track && !['melody', 'left'].includes(track)) edit(replaceBar(song, +bar, track));
    else { chosen = null; mark(); }
  };
  for (const b of root.querySelectorAll('[data-shift]')) b.onclick = () => { edit(changeNote(song, chosen, +b.dataset.shift), chosen); hear(chosen); };
  for (const b of root.querySelectorAll('[data-step]')) b.onclick = () => choose(Math.max(0, Math.min(song.notes.length - 1, chosen + +b.dataset.step)));
  $('mute').onclick = () => { edit(muteNote(song, chosen), chosen); hear(chosen); };
  $('remove').onclick = () => edit(removeNote(song, chosen));
  $('undo').onclick = () => { silence?.(); song = { ...before.pop(), title: song.title }; chosen = null; show(); onChange(song); };

  let width = innerWidth;
  addEventListener('resize', () => { if (song && innerWidth !== width) { width = innerWidth; show(); } }, { signal: life.signal });

  /** Montre la note qu'on entend, et fait défiler la page pour qu'elle reste visible. */
  function playing(track, note) {
    for (const g of score.querySelectorAll('.m-played')) g.classList.remove('m-played');
    if (note === null) return;
    const found = heads(track, note);
    for (const g of found) g.classList.add('m-played');
    reveal(found[0]);
  }
  function reveal(head) {
    const box = head?.getBoundingClientRect(), bar = $('bar').getBoundingClientRect();
    if (box && (box.top < bar.bottom + 40 || box.bottom > innerHeight - 60)) scrollBy({ top: (box.top + box.bottom - bar.height - innerHeight) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function button(running) {
    $('play').querySelector('path').setAttribute('d', running ? PAUSE : PLAY);
    $('play').querySelector('span').textContent = running ? T.pause : T.play;
  }
  $('play').onclick = () => {
    if (silence) { silence(); return; }
    const track = (view === 'tracks' && song.tracks.find(t => t.id === $('heard').value)) || { id: 'melody', notes: song.notes };
    const from = chosen !== null ? song.notes[chosen].start : place ?? undefined;
    let heard = null;
    chosen = null;
    mark();
    button(true);
    silence = play({ ...song, notes: track.notes }, {
      from,
      onNote: i => { heard = i; playing(track.id, i); },
      onEnd: at => { silence = null; place = at; button(false); playing(track.id, at === null ? null : heard); },
    });
  };
  // Pas à pas : on part de la note où la lecture s'est arrêtée, puis les flèches font entendre les notes une par une.
  $('step').onclick = () => {
    silence?.();
    if (chosen !== null) { chosen = null; mark(); return; }
    const next = song.notes.findIndex(n => n.end > (place ?? 0));
    choose(Math.max(0, next));
  };
  function choose(note) {
    if (!song.notes[note]) return;
    silence?.();
    chosen = note;
    place = song.notes[note].start;
    playing('melody', null);
    mark();
    reveal(heads('melody', note)[0]);
    hear(note);
  }
  /** Fait entendre une note de la mélodie, sauf si elle est muette. */
  function hear(note) { if (!song.notes[note].muted) sound(song.notes[note].midi); }

  const stop = () => silence?.();
  return {
    /** Le morceau, avec ses corrections. */
    get song() { return song; },
    get view() { return view; },
    open(next) { stop(); song = next; chosen = place = null; before = []; show(); onChange(song); },
    stop,
    close() { stop(); life.abort(); root.remove(); },
  };
}
