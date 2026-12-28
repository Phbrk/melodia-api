// La mélodie proposée : ce qui a été entendu, un peu simplifié pour se jouer et bien sonner.
import { QUALITIES } from './harmony.js';
import { TICKS, timeAt } from './quantize.js';

const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10, 11];
// Ce que coûtent, sur une confiance de 0 à 1 : sortir de l'harmonie, faire un saut isolé, être très brève. Et le minimum pour rester.
const SOUR = .5, LEAP = .5, BRIEF = .55, KEEP = .5;

/** La hauteur va-t-elle avec la tonalité, ou avec l'accord de ce moment ? */
function fits(n, { key, chords }) {
  if ((key.minor ? MINOR : MAJOR).includes((n.midi - key.tonic + 120) % 12)) return true;
  const beat = n.at / TICKS, chord = chords.find(c => c.beat <= beat && beat < c.beat + c.beats);
  return !!chord && QUALITIES[chord.quality].includes((n.midi - chord.root + 120) % 12);
}

/**
 * Rend les notes de `song` sans celles qui sont douteuses. Les autres gardent leur place et leur hauteur : rien n'est inventé.
 * Une note tenue rejoint la suivante si le trou est petit ; un vrai silence reste.
 */
export function idealize(song) {
  const { notes, parts, beats } = song, unit = TICKS / parts;
  if (notes.length < 4) return notes;
  const usual = notes.map(n => n.volume).sort((a, b) => a - b)[notes.length >> 1];
  const kept = notes.filter((n, i) => {
    let trust = n.sure * Math.min(1.2, 1 + (n.volume - usual) / 40);
    if (!fits(n, song)) trust -= SOUR;
    if (notes[i - 1] && notes[i + 1] && [notes[i - 1], notes[i + 1]].every(o => Math.abs(o.midi - n.midi) > 9)) trust -= LEAP;
    return (n.ticks <= TICKS / 4 ? trust * BRIEF : trust) >= KEEP;
  });
  return kept.map((n, i) => {
    const next = kept[i + 1], hole = next ? next.at - n.at - n.ticks : 0;
    if (hole <= 0 || hole > unit) return n;
    const ticks = next.at - n.at;
    return { ...n, ticks, end: Math.max(n.end, timeAt(beats, next.at / TICKS)) };
  });
}
