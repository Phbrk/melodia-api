// D'un morceau quelconque à sa mélodie : notes, accords, tonalité et mesures.
// Aucune dépendance, ni au navigateur ni à un serveur : le son ne quitte pas l'appareil.
import { bassLine, change, chords, key, perBeat } from './harmony.js';
import { idealize } from './ideal.js';
import { loop } from './loop.js';
import { agree, candidates, clean, FPS, lead, spoken, toNotes, tuning } from './melody.js';
import { beatAt, division, quantize, TICKS, timeAt } from './quantize.js';
import { beats, cover, meter, onsets, tempo } from './rhythm.js';
import { restrike } from './struck.js';
import { mixDown, normalize, RATE, resample } from './sound.js';

export { toHarpTab, chooseHarp, HARPS } from './harp.js';
export { chordName, keyName, measures, meterText, moveOnStaff, noteName, toAbc, toMidi, staves, toMusicXML } from './score.js';
export { changeNote, muteNote, removeNote, replaceBar } from './edit.js';
export { toPdf } from './print.js';
export { toSvg } from './staff.js';
export { TICKS } from './quantize.js';
export const VERSION = '0.3.0';

/**
 * Analyse un enregistrement.
 * `channels` : une ou plusieurs voies (Float32Array). `rate` : échantillons par seconde.
 * Rend un morceau, décrit dans le README, ou null si l'enregistrement est silencieux ou dure moins de deux secondes.
 */
export function analyze(channels, rate, { title = 'Sans titre' } = {}) {
  const x = normalize(resample(mixDown(Array.isArray(channels) ? channels : [channels]), rate));
  if (!x || x.length < 2 * RATE) return null;
  const duration = x.length / RATE, attack = onsets(x);

  let heard = candidates(x), line = lead(heard), shift = tuning(line), music = x;
  const written = (l, sound = x) => clean(toNotes(sound, l, shift, attack.all, sound === x ? 9 : 13));   // une boucle a souvent une batterie, qui imite les notes rejouées
  // Une voix parlée ou rappée, sur une musique en boucle : on efface la voix, et la mélodie est celle de la musique.
  const voice = line, turns = spoken(line) ? loop(x) : null;
  if (turns) {
    music = normalize(turns.sound) ?? x;
    heard = candidates(music, { pure: 1.8 });
    line = lead(heard);
    shift = tuning(line);
    line = agree(line, Math.round(turns.seconds * FPS), shift);
  }
  const found = beats(attack.all, tempo(attack.all)), steady = found.length >= 4, grid = cover(found, duration);
  const notes = turns ? written(line, music) : restrike(x, written(line), line, shift, grid);
  const presence = perBeat(music, grid, shift), long = new Float32Array(grid.length - 1);
  for (const n of notes) {
    const at = beatAt(grid, n.start), i = Math.round(at);
    if (Math.abs(at - i) < .2 && i < long.length) long[i] = Math.min(4, beatAt(grid, n.end) - at);
  }
  const { size, first } = meter(grid, attack.bass, change(presence), long);
  const harmony = chords(presence, first, size), parts = division(notes, grid);
  const gaps = grid.slice(1).map((b, i) => b - grid[i]).sort((a, b) => a - b);
  const detail = quantize(notes, grid, parts), tone = key(notes, harmony);
  // Les autres pistes : de quoi corriger la mélodie quand elle a perdu une note ou s'est trompée d'instrument.
  const tracks = [
    { id: 'detail', notes: detail },
    { id: 'low', notes: quantize(written(lead(heard, { high: -.06 }), music), grid, parts) },
    { id: 'bass', notes: bassLine(presence).map(n => ({ midi: n.midi, start: timeAt(grid, n.beat), end: timeAt(grid, n.beat + n.beats), at: n.beat * TICKS, ticks: n.beats * TICKS })) },
  ];
  if (turns) tracks.push({ id: 'voice', notes: quantize(written(voice), grid, parts) });
  return {
    title, duration, tempo: 60 / gaps[gaps.length >> 1], steady,
    size, parts, first, key: tone, tuning: Math.round(shift * 100),
    beats: grid, notes: idealize({ notes: detail, beats: grid, parts, chords: harmony, key: tone }), chords: harmony, tracks,
  };
}
