// La page d'essai : écouter, voir la partition, la jouer, l'emporter.
import { analyzeInBackground, listen, play, readFile } from './browser.js';
import { changeNote, HARPS, meterText, noteName, removeNote, replaceBar, toAbc, toHarpTab, toMidi, toMusicXML, toSvg } from './melodia.js';

const $ = id => document.getElementById(id), LONGEST = 180;
let song = null, mic = null, silence = null, clock = null, view = 'melody', chosen = null, before = [];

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
  melody: 'Touche une note pour la corriger.',
  piano: 'La mélodie à droite, les accords à gauche. Touche une note de la mélodie pour la corriger.',
  tracks: 'Une mesure de la mélodie est fausse ? Touche la même mesure sur une autre piste : elle prend sa place.',
};
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => { view = b.dataset.view; show(); };

/** Met en avant la note choisie et affiche de quoi la changer. */
function mark() {
  for (const g of $('portee').querySelectorAll('[data-head]')) g.classList.toggle('choisie', +g.dataset.head === chosen);
  $('correction').hidden = chosen === null;
  if (chosen !== null) $('note').textContent = frenchNote(song.notes[chosen].midi);
}
function edit(next, keep = null) {
  silence?.();
  before.push(song);
  song = { ...next, title: song.title };
  chosen = keep;
  show();
}
$('portee').onclick = e => {
  const { note, bar, track } = e.target.dataset;
  if (note !== undefined) { chosen = +note === chosen ? null : +note; mark(); }
  else if (track && !['melody', 'left'].includes(track)) edit(replaceBar(song, +bar, track));
  else { chosen = null; mark(); }
};
for (const b of document.querySelectorAll('[data-shift]')) b.onclick = () => edit(changeNote(song, chosen, +b.dataset.shift), chosen);
for (const b of document.querySelectorAll('[data-step]')) b.onclick = () => { chosen = Math.max(0, Math.min(song.notes.length - 1, chosen + +b.dataset.step)); mark(); };
$('retirer').onclick = () => edit(removeNote(song, chosen));
$('annuler').onclick = () => { silence?.(); song = { ...before.pop(), title: song.title }; chosen = null; show(); };

const tab = () => { $('tablature').textContent = toHarpTab(song, $('harmonica').value || null); };

let width = innerWidth;
addEventListener('resize', () => { if (song && innerWidth !== width) { width = innerWidth; show(); } });
$('harmonica').onchange = tab;
$('titre').oninput = () => { song.title = $('titre').value; tab(); };
$('jouer').onclick = () => {
  if (silence) { silence(); return; }
  $('jouer').textContent = 'Arrêter';
  const track = view === 'tracks' && song.tracks.find(t => t.id === $('ecoutee').value);
  silence = play(track ? { ...song, notes: track.notes } : song, { onEnd: () => { silence = null; $('jouer').textContent = 'Jouer'; } });
};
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
