// Corriger la mélodie. Chaque fonction rend un nouveau morceau et laisse l'ancien intact, pour pouvoir revenir en arrière.
import { timeAt, TICKS } from './quantize.js';
import { frame } from './score.js';

const timed = (song, n) => ({ ...n, start: timeAt(song.beats, n.at / TICKS), end: timeAt(song.beats, (n.at + n.ticks) / TICKS) });

/** Le morceau garde son cadre, même si une correction vide sa première ou sa dernière mesure. */
const keep = (song, notes) => ({ ...song, box: frame(song), notes });

/** Ce qui reste d'une note entre deux places. */
const clip = (n, a, b) => { const at = Math.max(n.at, a), end = Math.min(n.at + n.ticks, b); return end > at ? { ...n, at, ticks: end - at } : null; };

/** Remplace une mesure de la mélodie (`bar`, à partir de 0) par celle d'une autre piste ('detail', 'low', 'bass' ou 'voice'). */
export function replaceBar(song, bar, track) {
  const { begin, long } = frame(song), a = begin + bar * long, b = a + long, other = song.tracks.find(t => t.id === track);
  if (!other) throw new Error(`Piste inconnue : ${track}`);
  const notes = [
    ...song.notes.flatMap(n => [clip(n, -Infinity, a), clip(n, b, Infinity)]),
    ...other.notes.map(n => clip(n, a, b)),
  ].filter(Boolean).sort((x, y) => x.at - y.at).map(n => timed(song, n));
  return keep(song, notes);
}

/** Monte ou descend une note de la mélodie, en demi-tons. */
export function changeNote(song, index, shift) {
  return keep(song, song.notes.map((n, i) => i === index ? { ...n, midi: Math.max(24, Math.min(108, n.midi + shift)) } : n));
}

/** Supprime une note : un silence prend sa place, les autres ne bougent pas. */
export function removeNote(song, index) {
  return keep(song, song.notes.filter((_, i) => i !== index));
}

/** Rend une note muette, ou lui rend le son. Elle reste sur la partition, mais ne se joue plus et ne s'exporte pas. */
export function muteNote(song, index) {
  return keep(song, song.notes.map((n, i) => i === index ? { ...n, muted: !n.muted } : n));
}
