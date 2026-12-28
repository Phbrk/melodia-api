// Mesure la qualité de l'analyse sur les morceaux de morceaux.py : `node mesures/mesurer.mjs [dossier]`
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze } from '../js/melodia.js';
import { readWav } from './lire-wav.mjs';

const folder = process.argv[2] ?? '/tmp/melodia-mesures', only = process.argv[3] ?? '';
const mean = list => list.reduce((a, b) => a + b, 0) / (list.length || 1);

/** Paires (vraie note, note trouvée) : même hauteur, attaque à moins de 80 ms, chaque note une seule fois. */
function match(truth, notes, pitched = true) {
  const free = new Set(notes), pairs = [];
  for (const t of truth) {
    let best = null;
    for (const n of free) if ((!pitched || n.midi === t[0]) && Math.abs(n.start - t[1]) < .08 && (!best || Math.abs(n.start - t[1]) < Math.abs(best.start - t[1]))) best = n;
    if (best) free.delete(best);
    pairs.push([t, best]);
  }
  return pairs;
}

/** Part du temps où la basse trouvée a le bon nom de note. */
function bass(truth, r) {
  let good = 0, all = 0;
  for (const [midi, a, b] of truth.basse ?? []) for (let t = a; t < b; t += .1, all++) good += r.tracks[2].notes.some(n => n.start <= t && t < n.end && (n.midi - midi) % 12 === 0);
  return good / (all || 1);
}

const rows = readdirSync(folder).filter(f => f.endsWith('.wav') && f.includes(only)).sort().map(f => {
  const truth = JSON.parse(readFileSync(join(folder, f.replace('.wav', '.json')))), { rate, channels } = readWav(readFileSync(join(folder, f)));
  const began = performance.now(), r = analyze(channels, rate), spent = performance.now() - began;
  const pairs = match(truth.notes, r.notes), hit = pairs.filter(p => p[1]).length;
  const near = truth.beats.filter(b => r.beats.some(g => Math.abs(g - b) < .07)).length / truth.beats.length;
  const extra = r.beats.filter(g => g > truth.beats[0] - .1 && g < truth.beats.at(-1) + .1);
  const steps = pairs.slice(1).map((p, i) => pairs[i][1] && p[1] ? Math.abs((p[1].at - pairs[i][1].at) / 12 - (p[0][3] - pairs[i][0][3])) < .1 : null).filter(v => v !== null);
  let good = 0, all = 0;
  for (const [root, minor, a, b] of truth.chords) for (let t = a; t < b; t += .1, all++) {
    const c = r.chords.find(c => r.beats[c.beat] <= t && t < r.beats[c.beat + c.beats]);
    good += c?.root === root && (c.quality === 'm') === minor;
  }
  const bar = r.size === truth.size && truth.downs.some(d => r.beats.some((g, i) => (i - r.first) % r.size === 0 && Math.abs(g - d) < .07));
  return {
    morceau: f.slice(0, -4), precision: hit / (r.notes.length || 1), rappel: hit / truth.notes.length, pistes: truth.notes.filter((t, i) => pairs[i][1] || r.tracks.slice(0, 2).some(l => match([t], l.notes)[0][1])).length / truth.notes.length,
    basse: bass(truth, r),
    attaques: match(truth.notes, r.notes, false).filter(p => p[1]).length / truth.notes.length, rythme: mean(steps),
    temps: 2 * near / (1 + Math.max(1, extra.length / truth.beats.length)), accords: good / all,
    tonalite: +(r.key.tonic === truth.key[0] && r.key.minor === truth.key[1]), mesure: +bar, grille: +((r.parts === 3) === truth.swing),
    calcul: spent / 1000 / r.duration,
  };
});
const names = Object.keys(rows[0]).slice(1), show = r => names.map(n => r[n].toFixed(n === 'calcul' ? 3 : 2).padStart(Math.max(5, n.length))).join(' ');
console.log(' '.repeat(28), names.map(n => n.padStart(5)).join(' '));
for (const r of rows) console.log(r.morceau.padEnd(28), show(r));
const groups = { 'son direct': r => !r.morceau.endsWith('micro'), 'comme au micro': r => r.morceau.endsWith('micro'), 'chant': r => r.morceau.includes('chant'), 'témoins, jamais réglés dessus': r => r.morceau.startsWith('temoin'), tout: () => true };
for (const [g, f] of Object.entries(groups)) { const some = rows.filter(f); if (some.length) console.log(g.padEnd(28), show(Object.fromEntries(names.map(n => [n, mean(some.map(r => r[n]))])))); }
