// Cherche tout seul de meilleurs réglages. Pas d'IA : on tourne un bouton, on transcrit les morceaux d'essai, on compare
// avec les vraies notes, et on garde le changement s'il y a moins d'erreurs. Les morceaux « temoin » ne servent qu'à la vérification finale.
//
//   node mesures/regler.mjs dossier [dossier…] [--morceaux 72] [--minutes 10] [--ecrire]
//
// Les dossiers viennent de morceaux.py et de enregistrements.py. Sans --ecrire, le code n'est pas touché.
// Les réglages restent écrits dans js/ : on travaille sur une copie, où chaque nombre de BOUTONS devient variable.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { readWav } from './lire-wav.mjs';

const JS = fileURLToPath(new URL('../js', import.meta.url));
// Nom, fichier, et le texte qui entoure le nombre. `écoute` : il change les hauteurs entendues, le calcul le plus long.
const BOUTONS = [
  ['harmoniques', 'melody.js', 'FADE = ', ',', 'écoute'], ['pairs', 'melody.js', '(h % 2 ? ', ' : 1)', 'écoute'], ['douceur', 'melody.js', '/ top) ** ', ';', 'écoute'],
  ['fenetre', 'melody.js', 'SPAN = ', ';', 'écoute'], ['silence', 'melody.js', 'silence = ', ','], ['quitter', 'melody.js', 'leave = ', ','],
  ['saut', 'melody.js', 'jump = ', ','], ['aigu', 'melody.js', 'high = ', ','], ['registre', 'melody.js', 'near = ', ','], ['largeur', 'melody.js', 'slack = ', ' }'],
  ['distance', 'melody.js', 'Math.min(d, 2) * 3 + ', ' *'], ['changer', 'melody.js', 'change = ', ')'], ['octave', 'melody.js', 'closer > ', ')'],
  ['faible', 'melody.js', 'faint = ', ','], ['terne', 'melody.js', 'dim = ', ' }'], ['rejouee', 'melodia.js', 'sound === x ? ', ' :'],
  ['fausse', 'ideal.js', 'SOUR = ', ','], ['isolee', 'ideal.js', 'LEAP = ', ','], ['breve', 'ideal.js', 'BRIEF = ', ','], ['rester', 'ideal.js', 'KEEP = ', ';'],
].map(([nom, fichier, avant, apres, genre]) => ({ nom, fichier, avant, apres, genre }));

/** Remplace le nombre d'un bouton dans `code`. `par(nombre)` rend le nouveau texte. */
function tourner(code, { nom, avant, apres }, par) {
  const places = [];
  for (let i = code.indexOf(avant); i >= 0; i = code.indexOf(avant, i + 1)) { const a = i + avant.length, b = code.indexOf(apres, a); if (/^[\d.]+$/.test(code.slice(a, b))) places.push([a, b]); }
  if (places.length !== 1) throw new Error(`Bouton introuvable ou en double : ${nom}`);
  const [[a, b]] = places;
  return code.slice(0, a) + par(+code.slice(a, b)) + code.slice(b);
}

/** Deux moitiés : les notes (hauteur et attaque à 80 ms près), et le temps passé sur la bonne hauteur. Entre 0 et 1. */
function noter(notes, vraies, duree) {
  const libres = new Set(notes);
  let justes = 0, ensemble = 0, ecrit = 0, joue = 0;
  for (const [midi, debut] of vraies) for (const n of libres) if (n.midi === midi && Math.abs(n.start - debut) < .08) { libres.delete(n); justes++; break; }
  for (let t = 0; t < duree; t += .04) {
    const n = notes.find(n => n.start <= t && t < n.end), v = vraies.find(v => v[1] <= t && t < v[2]);
    ecrit += !!n; joue += !!v; ensemble += !!n && !!v && n.midi === v[0];
  }
  return justes / (notes.length + vraies.length || 1) + ensemble / (ecrit + joue || 1);
}

const famille = chemin => /piano/.test(basename(chemin)) ? 'piano' : /guitare/.test(basename(chemin)) ? 'guitares' : /-/.test(basename(chemin)) && /vrai/.test(chemin) ? 'autres instruments' : 'morceaux fabriqués';
const moyenne = l => l.reduce((a, b) => a + b, 0) / (l.length || 1);
/** La moyenne des familles, pour que la plus nombreuse ne décide pas seule. */
const resumer = notes => { const g = Object.groupBy(notes, n => famille(n.chemin)), par = Object.fromEntries(Object.entries(g).map(([k, l]) => [k, moyenne(l.map(n => n.note))])); return { par, total: moyenne(Object.values(par)), notes: new Map(notes.map(n => [n.chemin, n.note])) }; };
/** Mieux, et pas par hasard : le gain moyen dépasse son incertitude, et aucune famille n'y perd vraiment. */
function mieuxQue(r, avant) {
  const ecarts = [...r.notes].map(([k, v]) => v - avant.notes.get(k)), m = moyenne(ecarts), doute = Math.sqrt(moyenne(ecarts.map(e => (e - m) ** 2)) / ecarts.length);
  return r.total > avant.total + .0005 && m > doute && Object.keys(r.par).every(k => r.par[k] > avant.par[k] - .001);
}

if (isMainThread) await chercher(); else await travailler();

async function travailler() {
  const { copie, chemins } = workerData, sons = chemins.map(chemin => ({ chemin, ...readWav(readFileSync(chemin)), vraies: JSON.parse(readFileSync(chemin.replace(/wav$/, 'json'))).notes }));
  globalThis.BOUTONS = {};
  const { analyze } = await import(pathToFileURL(join(copie, 'melodia.js')));
  parentPort.on('message', ({ valeurs, temoins }) => {
    Object.assign(globalThis.BOUTONS, valeurs);
    parentPort.postMessage(sons.filter(s => /^temoin/.test(basename(s.chemin)) === temoins).map(({ chemin, channels, rate, vraies }) => {
      globalThis.MORCEAU = chemin;
      const r = analyze(channels, rate);
      return { chemin, note: r ? noter(r.notes, vraies, r.duration) : 0 };
    }));
  });
}

async function chercher() {
  const args = process.argv.slice(2), option = (nom, sinon) => { const i = args.indexOf(nom); return i < 0 ? sinon : +args.splice(i, 2)[1]; };
  const combien = option('--morceaux', 72), minutes = option('--minutes', 10), ecrire = args.includes('--ecrire'), dossiers = args.filter(a => !a.startsWith('--'));
  if (!dossiers.length) throw new Error('Donne au moins un dossier de morceaux.');
  const tous = dossiers.flatMap(d => readdirSync(d).filter(f => f.endsWith('.wav')).sort().map(f => join(d, f)));
  const choisir = (l, n) => Object.values(Object.groupBy(l, famille)).flatMap(g => { const k = Math.min(g.length, Math.round(n / 3)); return Array.from({ length: k }, (_, i) => g[Math.floor((i + .5) * g.length / k)]); });
  const chemins = [...choisir(tous.filter(f => !/^temoin/.test(basename(f))), combien), ...choisir(tous.filter(f => /^temoin/.test(basename(f))), 90)];

  // La copie : les nombres deviennent variables, et les hauteurs entendues sont gardées tant que leurs réglages ne bougent pas.
  const copie = mkdtempSync(join(tmpdir(), 'melodia-regler-')), depart = {};
  cpSync(JS, copie, { recursive: true });
  const modifier = (fichier, f) => writeFileSync(join(copie, fichier), f(readFileSync(join(copie, fichier), 'utf8')));
  for (const b of BOUTONS) modifier(b.fichier, code => tourner(code, b, v => { depart[b.nom] = v; return `globalThis.BOUTONS.${b.nom}`; }));
  // Lus une fois au chargement dans js/, ces nombres sont relus à chaque usage dans la copie.
  const constantes = { FADE: 'harmoniques', SPAN: 'fenetre' }, ideales = { SOUR: 'fausse', LEAP: 'isolee', BRIEF: 'breve', KEEP: 'rester' };
  const relire = noms => code => Object.entries(noms).reduce((c, [mot, nom]) => c.replace(new RegExp(`\\b${mot}\\b(?! = )`, 'g'), `globalThis.BOUTONS.${nom}`), code);
  modifier('melody.js', relire(constantes));
  modifier('ideal.js', relire(ideales));
  const ecoute = BOUTONS.filter(b => b.genre).map(b => b.nom);
  modifier('melodia.js', code => code
    .replace('candidates(x)', 'garder("hauteurs", BOUTONS_ECOUTE, () => candidates(x))').replace('onsets(x)', 'garder("attaques", [], () => onsets(x))')
    .replace(/\n.*id: 'low'.*/, '')
    + `\nconst BOUTONS_ECOUTE = ${JSON.stringify(ecoute)}, memoire = new Map();\nfunction garder(quoi, noms, calcul) {
  const cle = globalThis.MORCEAU + quoi, reglages = noms.map(n => globalThis.BOUTONS[n]).join(), vu = memoire.get(cle) ?? [];
  let bon = vu.find(v => v.reglages === reglages);
  if (!bon) { bon = { reglages, valeur: calcul() }; memoire.set(cle, [bon, ...vu].slice(0, 2)); }
  return bon.valeur;\n}\n`);

  const n = Math.min(chemins.length, availableParallelism()), ouvriers = Array.from({ length: n }, (_, i) => new Worker(new URL(import.meta.url), { workerData: { copie, chemins: chemins.filter((_, k) => k % n === i) } }));
  for (const o of ouvriers) o.on('error', e => { throw e; });
  const mesurer = async (valeurs, temoins = false) => resumer((await Promise.all(ouvriers.map(o => new Promise(ok => { o.once('message', ok); o.postMessage({ valeurs, temoins }); })))).flat());
  const dire = r => `${(100 * r.total).toFixed(2)}  (${Object.entries(r.par).map(([k, v]) => `${k} ${(100 * v).toFixed(1)}`).join(', ')})`;

  const debut = performance.now(), fini = () => performance.now() - debut > minutes * 6e4;
  let valeurs = { ...depart }, meilleur = await mesurer(valeurs), essais = 1;
  console.log('départ', dire(meilleur));
  for (const pas of [1.2, 1.1]) {
    for (const { nom } of BOUTONS) for (const facteur of [pas, 1 / pas]) {
      let garde = false;
      while (!fini()) {
        const essai = { ...valeurs, [nom]: +(valeurs[nom] * facteur).toPrecision(3) }, r = await mesurer(essai);
        essais++;
        if (!mieuxQue(r, meilleur)) break;
        valeurs = essai; meilleur = r; garde = true;
        console.log(`${nom} ${valeurs[nom]}`.padEnd(22), dire(r));
      }
      if (garde) break;
    }
    if (fini()) break;
  }
  const change = Object.keys(valeurs).filter(k => valeurs[k] !== depart[k]);
  console.log(`\n${essais} essais, ${change.length} réglages changés :`, change.map(k => `${k} ${depart[k]} -> ${valeurs[k]}`).join(', '));
  const avant = await mesurer(depart, true), apres = await mesurer(valeurs, true);
  console.log('témoins avant', dire(avant), '\ntémoins après', dire(apres));
  for (const o of ouvriers) o.terminate();
  rmSync(copie, { recursive: true });
  const sain = apres.total > avant.total && Object.keys(avant.par).every(k => apres.par[k] > avant.par[k] - .005);
  if (!change.length || !sain) return console.log('Les témoins ne confirment pas : on garde les réglages actuels.');
  if (ecrire) for (const b of BOUTONS) if (change.includes(b.nom)) { const f = join(JS, b.fichier); writeFileSync(f, tourner(readFileSync(f, 'utf8'), b, () => valeurs[b.nom])); }
  console.log(ecrire ? 'Les témoins confirment : réglages écrits dans js/.' : 'Les témoins confirment. Relance avec --ecrire pour les garder.');
}
