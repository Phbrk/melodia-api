// La page d'essai : écouter, voir la partition, la jouer, l'emporter.
import { analyzeInBackground, listen, readFile } from './browser.js';
import { createEditor, spokenNote } from './editor.js';
import { createExample } from './example.js';
import { HARPS, meterText, toAbc, toHarpTab, toMidi, toMusicXML, toPdf, VERSION } from './melodia.js';
import { playSign } from './sign.js';

const $ = id => document.getElementById(id), LONGEST = 600;                  // en secondes
let mic = null, clock = null;
const tab = () => { $('tablature').textContent = toHarpTab(editor.song, $('harmonica').value || null); }, editor = createEditor($('partition'), { onChange: tab });

$('harmonica').innerHTML = `<option value="">la mieux adaptée</option>${HARPS.map(k => `<option>${k}</option>`).join('')}`;

// L'adresse n'est pas écrite en entier, pour ne pas la donner aux robots à spam.
const ADDRESS = ['contact', 'phbrk.fr'].join('@'), about = () => [`Trouvé : ${$('infos').textContent || 'rien'}`, '---', `Melodia, version ${VERSION}`, navigator.userAgent];
const example = createExample($('exemple'), { address: ADDRESS, about });

const say = text => { $('etat').textContent = text; };
const level = v => $('niveau').style.setProperty('--volume', v.toFixed(2));

$('ecouter').onclick = async () => {
  if (mic) { finish(); return; }
  editor.stop();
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
    say(`J'écoute depuis ${s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')}`}. Appuie quand tu en as assez.`);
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
  editor.stop();
  say('Lecture du fichier…');
  try { await write(await readFile(file), file.name.replace(/\.\w+$/, '')); } catch { say("Ce fichier n'a pas pu être lu."); }
};

async function write({ channels, rate }, title) {
  $('ecouter').disabled = true;
  example.close();
  $('infos').textContent = '';
  say('La mélodie s\'écrit…');
  try {
    const found = await analyzeInBackground(channels, rate, { title });
    if (!found) say("Je n'ai rien entendu. Rapproche l'appareil du son.");
    else if (!found.notes.length) say("Je n'ai pas trouvé de mélodie dans ce passage.");
    else {
      $('titre').value = title;
      say(found.steady ? 'Voilà un brouillon : écoute-le pour repérer les notes à corriger.' : 'Voilà un brouillon. Je n\'ai pas entendu de pulsation nette, le rythme est approximatif.');
      $('infos').textContent = `${keyText(found.key)}, mesure à ${meterText(found)}, ${Math.round(found.tempo)} temps par minute`;
      $('resultat').hidden = false;
      editor.open(found);
    }
  } catch { say("L'analyse a échoué. Essaie avec un passage plus court."); }
  example.open(channels, rate, title);
  $('ecouter').disabled = false;
}

const keyText = ({ tonic, minor, fifths }) => `${spokenNote(60 + tonic, fifths)} ${minor ? 'mineur' : 'majeur'}`;

$('harmonica').onchange = tab;
$('titre').oninput = () => { editor.song.title = $('titre').value; example.rename($('titre').value); tab(); };
$('copier').onclick = async () => {
  try { await navigator.clipboard.writeText($('tablature').textContent); $('copier').textContent = 'Copié'; } catch { $('copier').textContent = 'Copie refusée'; }
  setTimeout(() => { $('copier').textContent = 'Copier pour Harpsistant'; }, 2000);
};
const FORMATS = { pdf: [toPdf, 'application/pdf'], musicxml: [toMusicXML, 'application/vnd.recordare.musicxml+xml'], mid: [toMidi, 'audio/midi'], abc: [toAbc, 'text/vnd.abc'] };
for (const button of document.querySelectorAll('[data-format]')) button.onclick = () => {
  const [make, type] = FORMATS[button.dataset.format], a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([make(editor.song, { view: editor.view })], { type }));
  a.download = `${editor.song.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'melodie'}.${button.dataset.format}`;
  a.click();
  // L'iPhone demande d'abord s'il faut télécharger : le fichier doit encore être là quand on répond.
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};

// Pied de page.
$('ecrire').removeAttribute('target');
$('ecrire').href = `mailto:${ADDRESS}?subject=${encodeURIComponent('Melodia : aide, bug ou idée')}&body=${encodeURIComponent(['', '', '', '---', `Melodia, version ${VERSION}`, navigator.userAgent].join('\r\n'))}`;
playSign(document.querySelector('.sign svg'), document.querySelector('.sign canvas'));

// Au prochain passage, la page marche hors ligne et ses fichiers sont toujours de la même version.
navigator.serviceWorker?.register('sw.js').catch(() => {});
