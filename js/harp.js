// Tablature d'harmonica diatonique (accordage Richter), dans la notation que Harpsistant importe.
import { audible, measures } from './score.js';
import { TICKS } from './quantize.js';

const BLOW = [0, 4, 7, 12, 16, 19, 24, 28, 31, 36], DRAW = [2, 7, 11, 14, 17, 21, 23, 26, 29, 33];
const DRAW_BENDS = [1, 2, 3, 1, 0, 1, 0, 0, 0, 0], BLOW_BENDS = [0, 0, 0, 0, 0, 0, 0, 1, 1, 2];
const KEY_MIDI = { G: 55, Ab: 56, A: 57, Bb: 58, B: 59, C: 60, Db: 61, D: 62, Eb: 63, E: 64, F: 65, 'F#': 66 };
const FRENCH = { C: 'Do', Db: 'Ré♭', D: 'Ré', Eb: 'Mi♭', E: 'Mi', F: 'Fa', 'F#': 'Fa♯', G: 'Sol', Ab: 'La♭', A: 'La', Bb: 'Si♭', B: 'Si' };
export const HARPS = Object.keys(KEY_MIDI);

const tables = new Map();
/** Pour chaque hauteur jouable, la façon la plus simple de la jouer, avec les préférences de Harpsistant. */
function table(key) {
  if (tables.has(key)) return tables.get(key);
  const t = new Map(), base = KEY_MIDI[key];
  const add = (midi, cost, text) => { if (!t.has(midi) || t.get(midi).cost > cost) t.set(midi, { cost, text }); };
  for (let h = 1; h <= 10; h++) {
    const ease = h > 7 ? 2.5 : h >= 4 ? 0 : .5;
    for (const [scale, bends, sign] of [[BLOW, BLOW_BENDS, ''], [DRAW, DRAW_BENDS, '-']]) {
      add(base + scale[h - 1], ease + (sign ? .01 : 0), sign + h);
      for (let b = 1; b <= bends[h - 1]; b++) add(base + scale[h - 1] - b, 3 + b, sign + h + "'".repeat(b));
    }
    if ([1, 4, 5, 6].includes(h)) add(base + DRAW[h - 1] + 1, 12, `${h}°`);
    if ([7, 9, 10].includes(h)) add(base + BLOW[h - 1] + 1, 12, `-${h}°`);
  }
  tables.set(key, t);
  return t;
}

/** L'harmonica le plus confortable et le décalage en demi-tons. `key` imposé : on transpose ; sinon la tonalité est gardée. */
export function chooseHarp(midis, key = null) {
  let best = null;
  for (const k of key ? [key] : HARPS) for (let shift = -36; shift <= 36; shift += key ? 1 : 12) {
    let cost = Math.abs(shift) * .01 + (shift % 12 ? 1.5 : 0) + ('CAGD'.includes(k) ? 0 : .5);
    for (const m of midis) cost += table(k).get(m + shift)?.cost ?? 40;
    if (!best || cost < best.cost) best = { key: k, shift, cost };
  }
  return best;
}

/** Texte à importer dans Harpsistant, quatre mesures par ligne. `key` : l'harmonica voulu, sinon le mieux adapté. */
export function toHarpTab(whole, key = null) {
  const song = audible(whole);
  if (key && !(key in KEY_MIDI)) throw new Error(`Harmonica inconnu : ${key}`);
  if (!song.notes.length) return '';
  const { bars } = measures(song), harp = chooseHarp(song.notes.map(n => n.midi), key), holes = table(harp.key);
  const write = midi => {
    for (const fold of [0, 12, -12, 24, -24, 36, -36]) { const h = holes.get(midi + harp.shift + fold); if (h) return h.text; }
    return '';
  };
  let rested = true;
  const flat = bars.flat(), texts = [];
  let index = 0;
  for (const bar of bars) {
    const out = [];
    for (const item of bar) {
      const i = index++;
      if (!item.pitches.length) { if (!rested && item.ticks >= TICKS) { out.push(','); rested = true; } continue; }
      if (item.from) continue;
      let ticks = item.ticks;
      for (let j = i; flat[j].tied; j++) ticks += flat[j + 1].ticks;
      const text = write(item.pitches[0]);
      if (text) { out.push(text + (ticks >= 2 * TICKS ? '~' : '')); rested = false; }
    }
    texts.push(out.join(' '));
  }
  // Un silence tout à la fin ne se joue pas.
  for (let i = texts.length - 1; i >= 0 && !/\d/.test(texts[i]); i--) texts[i] = '';
  const end = texts.findLastIndex(Boolean);
  if (end >= 0) texts[end] = texts[end].replace(/ ,$/, '');
  const lines = [];
  for (let i = 0; i < texts.length; i += 4) {
    const line = texts.slice(i, i + 4).filter(Boolean).join(' | ');
    if (/\d/.test(line)) lines.push(line);
  }
  // La position se compte en quintes, de la tonalité de l'harmonica à celle qu'on entend.
  const position = (((song.key.tonic + harp.shift - KEY_MIDI[harp.key]) * 7 % 12) + 12) % 12 + 1;
  return `Titre: ${song.title.replace(/\s+/g, ' ').trim() || 'Sans titre'}\nHarmonica: ${FRENCH[harp.key]} (${harp.key})\nPosition: ${position}\n\n${lines.join('\n')}\n`;
}
