// La page d'essai : écouter, voir la partition, la jouer, l'emporter.
import { analyzeInBackground, listen, play, readFile, sound } from './browser.js';
import { changeNote, HARPS, meterText, moveOnStaff, muteNote, noteName, removeNote, replaceBar, toAbc, toHarpTab, toMidi, toMusicXML, toSvg, VERSION } from './melodia.js';
import { playSign } from './sign.js';

const $ = id => document.getElementById(id), LONGEST = 180;
let song = null, mic = null, silence = null, clock = null, view = 'melody', chosen = null, place = null, before = [];

$('harmonica').innerHTML = `<option value="">la mieux adaptée</option>${HARPS.map(k => `<option>${k}</option>`).join('')}`;

const say = text => { $('etat').textContent = text; };
const level = v => $('niveau').style.setProperty('--volume', v.toFixed(2));

$('ecouter').onclick = async () => {
  if (mic) { finish(); return; }
  silence?.();
  $('ecouter').disabled = true;
  try {
    mic = await listen({ onLevel: v => level(Math.min(1, v * 1.5)) });
  } catch (e) {
    say(e.name === 'NotAllowedError' ? 'Autorise le micro pour ce site, puis réessaie.' : "Le micro n'est pas disponible. Tu peux choisir un fichier.");
    return;
  } finally { $('ecouter').disabled = false; }
  const start = Date.now();
  $('libelle').textContent = 'Écrire';
  const tick = () => {
    const s = Math.round((Date.now() - start) / 1000);
    say(`J'écoute depuis ${s} s. Appuie quand tu en as assez.`);
    if (s >= LONGEST) finish();
  };
  tick();
  clock = setInterval(tick, 1000);
};

function finish() {
  clearInterval(clock);
  const sound = mic.stop();
  mic = null;
  level(0);
  $('libelle').textContent = 'Écouter';
  write(sound, 'Sans titre');
}

$('fichier').onchange = async e => {
  const [file] = e.target.files;
  e.target.value = '';
  if (!file || mic) return;
  silence?.();
  say('Lecture du fichier…');
  try { await write(await readFile(file), file.name.replace(/\.\w+$/, '')); } catch { say("Ce fichier n'a pas pu être lu."); }
};

async function write({ channels, rate }, title) {
  $('ecouter').disabled = true;
  say('La mélodie s\'écrit…');
  try {
    const found = await analyzeInBackground(channels, rate, { title });
    if (!found) say("Je n'ai rien entendu. Rapproche l'appareil du son.");
    else if (!found.notes.length) say("Je n'ai pas trouvé de mélodie dans ce passage.");
    else {
      song = found;
      chosen = null;
      place = null;
      before = [];
      $('titre').value = title;
      say(found.steady ? 'Voilà un brouillon : écoute-le pour repérer les notes à corriger.' : 'Voilà un brouillon. Je n\'ai pas entendu de pulsation nette, le rythme est approximatif.');
      show();
    }
  } catch { say("L'analyse a échoué. Essaie avec un passage plus court."); }
  $('ecouter').disabled = false;
}

const signs = text => text.replace('#', '♯').replace('b', '♭');
const FRENCH = { C: 'Do', D: 'Ré', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };
function frenchKey({ tonic, minor, fifths }) {
  const [letter, sign = ''] = noteName(60 + tonic, fifths, false);
  return `${FRENCH[letter]}${signs(sign)} ${minor ? 'mineur' : 'majeur'}`;
}

function frenchNote(midi) {
  const [letter, ...rest] = noteName(midi, song.key.fifths, false);
  return FRENCH[letter] + signs(rest.join(''));
}

function show() {
  $('resultat').hidden = false;
  $('infos').textContent = `${frenchKey(song.key)}, mesure à ${meterText(song)}, ${Math.round(song.tempo)} temps par minute`;
  $('portee').innerHTML = toSvg(song, { view, touch: true, width: Math.max(360, Math.min(860, $('portee').clientWidth)) });
  for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-pressed', b.dataset.view === view);
  $('aide').textContent = HELP[view];
  $('ecoutee').hidden = view !== 'tracks';
  $('annuler').hidden = !before.length;
  mark();
  tab();
}

const HELP = {
  melody: 'Touche une note pour la choisir, puis glisse-la vers le haut ou le bas.',
  piano: 'La mélodie à droite, les accords à gauche. Touche une note de la mélodie, puis glisse-la vers le haut ou le bas.',
  tracks: 'Une mesure de la mélodie est fausse ? Touche la même mesure sur une autre piste : elle prend sa place.',
};
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => { view = b.dataset.view; show(); };

const heads = (track, note = null) => $('portee').querySelectorAll(`[data-of="${track}"]${note === null ? '' : `[data-head="${note}"]`}`);

/** Met en avant la note choisie et affiche de quoi la changer. */
function mark() {
  for (const g of heads('melody')) g.classList.toggle('choisie', +g.dataset.head === chosen);
  for (const zone of $('portee').querySelectorAll('[data-note]')) {
    zone.classList.toggle('prise', +zone.dataset.note === chosen);
    if (+zone.dataset.note === chosen) zone.parentNode.append(zone);      // au-dessus de ses voisines
  }
  // Les commandes s'ouvrent au-dessus de la partition : la page défile d'autant, pour que la note reste sous le doigt.
  const top = $('portee').getBoundingClientRect().top;
  $('correction').hidden = chosen === null;
  $('pas').setAttribute('aria-pressed', chosen !== null);
  if (chosen !== null) {
    $('note').textContent = frenchNote(song.notes[chosen].midi);
    $('muet').setAttribute('aria-pressed', !!song.notes[chosen].muted);
  }
  scrollBy({ top: $('portee').getBoundingClientRect().top - top, behavior: 'instant' });
}
function edit(next, keep = null) {
  silence?.();
  before.push(song);
  song = { ...next, title: song.title };
  chosen = keep;
  show();
}

// Glisser une note : au doigt, seulement celle qui est choisie, pour que la page continue de défiler ailleurs.
let drag = null, dragged = false;
$('portee').onpointerdown = e => {
  const { note } = e.target.dataset;
  dragged = false;
  if (drag || !e.isPrimary || e.button || note === undefined || (e.pointerType !== 'mouse' && +note !== chosen)) return;
  const unit = 5 * $('portee').firstElementChild.getScreenCTM().a;
  drag = { id: e.pointerId, note: +note, from: e.clientY, unit, size: Math.max(7, unit), steps: 0, midi: song.notes[note].midi };
};
$('portee').onpointermove = e => {
  if (e.pointerId !== drag?.id) return;
  const steps = Math.round((drag.from - e.clientY) / drag.size), midi = moveOnStaff(song.notes[drag.note].midi, steps, song.key.fifths);
  if (steps === drag.steps || midi < 36 || midi > 96) return;
  if (!dragged) { silence?.(); dragged = true; chosen = drag.note; mark(); $('portee').setPointerCapture(e.pointerId); }
  Object.assign(drag, { steps, midi });
  for (const g of heads('melody', drag.note)) g.setAttribute('transform', `translate(0 ${-5 * steps})`);
  $('note').textContent = frenchNote(midi);
  sound(midi);
};
// Tant qu'une note est tenue, le doigt ne fait pas défiler la page.
$('portee').addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });
$('portee').onpointerup = e => {
  if (e.pointerId !== drag?.id) return;
  const { note, midi, steps } = drag;
  drag = null;
  if (steps) edit(changeNote(song, note, midi - song.notes[note].midi), note); else if (dragged) mark();
};
$('portee').onpointercancel = e => { if (e.pointerId === drag?.id) { drag = null; show(); } };

$('portee').onclick = e => {
  if (dragged) { dragged = false; return; }
  const { note, bar, track } = e.target.dataset;
  if (note !== undefined) {
    if (+note === chosen) { chosen = null; mark(); } else choose(+note);
  }
  else if (track && !['melody', 'left'].includes(track)) edit(replaceBar(song, +bar, track));
  else { chosen = null; mark(); }
};
for (const b of document.querySelectorAll('[data-shift]')) b.onclick = () => { edit(changeNote(song, chosen, +b.dataset.shift), chosen); hear(chosen); };
for (const b of document.querySelectorAll('[data-step]')) b.onclick = () => choose(Math.max(0, Math.min(song.notes.length - 1, chosen + +b.dataset.step)));
$('muet').onclick = () => { edit(muteNote(song, chosen), chosen); hear(chosen); };
$('retirer').onclick = () => edit(removeNote(song, chosen));
$('annuler').onclick = () => { silence?.(); song = { ...before.pop(), title: song.title }; chosen = null; show(); };

const tab = () => { $('tablature').textContent = toHarpTab(song, $('harmonica').value || null); };

let width = innerWidth;
addEventListener('resize', () => { if (song && innerWidth !== width) { width = innerWidth; show(); } });
$('harmonica').onchange = tab;
$('titre').oninput = () => { song.title = $('titre').value; tab(); };
/** Montre la note qu'on entend, et fait défiler la page pour qu'elle reste visible. */
function playing(track, note) {
  for (const g of $('portee').querySelectorAll('.jouee')) g.classList.remove('jouee');
  if (note === null) return;
  const found = heads(track, note);
  for (const g of found) g.classList.add('jouee');
  reveal(found[0]);
}
function reveal(head) {
  const box = head?.getBoundingClientRect(), bar = document.querySelector('.lecture').getBoundingClientRect();
  if (box && (box.top < bar.bottom + 40 || box.bottom > innerHeight - 60)) scrollBy({ top: (box.top + box.bottom - bar.height - innerHeight) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
const PLAY = 'M4 2v12l10-6z', PAUSE = 'M3 2h4v12H3zM9 2h4v12H9z';
function button(running) {
  $('jouer').querySelector('path').setAttribute('d', running ? PAUSE : PLAY);
  $('jouer').querySelector('span').textContent = running ? 'Pause' : 'Lecture';
}
$('jouer').onclick = () => {
  if (silence) { silence(); return; }
  const track = (view === 'tracks' && song.tracks.find(t => t.id === $('ecoutee').value)) || { id: 'melody', notes: song.notes };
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
$('pas').onclick = () => {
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
$('copier').onclick = async () => {
  try { await navigator.clipboard.writeText($('tablature').textContent); $('copier').textContent = 'Copié'; } catch { $('copier').textContent = 'Copie refusée'; }
  setTimeout(() => { $('copier').textContent = 'Copier pour Harpsistant'; }, 2000);
};
const FORMATS = { musicxml: [toMusicXML, 'application/vnd.recordare.musicxml+xml'], mid: [toMidi, 'audio/midi'], abc: [toAbc, 'text/vnd.abc'] };
for (const button of document.querySelectorAll('[data-format]')) button.onclick = () => {
  const [make, type] = FORMATS[button.dataset.format], a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([make(song, { view })], { type }));
  a.download = `${song.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'melodie'}.${button.dataset.format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

// Pied de page. L'adresse n'est pas écrite en entier, pour ne pas la donner aux robots à spam.
$('ecrire').removeAttribute('target');
$('ecrire').href = `mailto:${['contact', 'phbrk.fr'].join('@')}?subject=${encodeURIComponent('Melodia : aide, bug ou idée')}&body=${encodeURIComponent(['', '', '', '---', `Melodia, version ${VERSION}`, navigator.userAgent].join('\r\n'))}`;
playSign(document.querySelector('.sign svg'), document.querySelector('.sign canvas'));

// Au prochain passage, la page marche hors ligne et ses fichiers sont toujours de la même version.
navigator.serviceWorker?.register('sw.js').catch(() => {});
