// Relit un morceau reçu de l'extérieur. L'écriture des partitions suppose des nombres entiers et bien rangés :
// une valeur de travers pourrait la faire tourner sans fin.
import { TICKS } from '../js/quantize.js';
import { Refusal } from './refus.js';

const MOST = 5000, LONGEST = 5000 * TICKS;                   // notes par piste, et subdivisions du morceau
const TRACKS = ['detail', 'low', 'bass'];

/** Rend un morceau neuf qui ne contient que ce qui sert à écrire, ou refuse en disant ce qui ne va pas. */
export function checkSong(bytes) {
  const need = (ok, what) => { if (!ok) throw new Refusal(422, 'bad_song', `Morceau illisible : ${what}.`); };
  const whole = (v, a, b, what) => { need(Number.isInteger(v) && v >= a && v <= b, `${what} doit être un entier de ${a} à ${b}`); return v; };
  const list = (v, what) => { need(Array.isArray(v) && v.length <= MOST, `${what} doit être une liste de ${MOST} éléments au plus`); return v; };
  let song;
  try { song = JSON.parse(new TextDecoder().decode(bytes)); } catch { need(false, "ce n'est pas du JSON"); }
  need(song && typeof song === 'object', 'un objet est attendu');

  const size = whole(song.size, 1, 12, 'size'), long = size * TICKS;
  need([3, 4].includes(song.parts), 'parts doit être 3 ou 4');
  const unit = TICKS / song.parts;
  need(Number.isFinite(song.tempo) && song.tempo >= 10 && song.tempo <= 1000, 'tempo doit être un nombre de 10 à 1000');
  const notes = (v, what) => list(v, what).map(n => {
    const at = whole(n?.at, 0, LONGEST, `${what}.at`), ticks = whole(n.ticks, unit, LONGEST, `${what}.ticks`);
    need(at % unit === 0 && ticks % unit === 0, `${what} : at et ticks doivent être des multiples de ${unit}`);
    return { midi: whole(n.midi, 0, 127, `${what}.midi`), at, ticks, ...n.muted === true && { muted: true } };
  });
  const out = {
    title: String(song.title ?? 'Sans titre').slice(0, 200), tempo: song.tempo, size, parts: song.parts, first: whole(song.first, 0, MOST, 'first'),
    key: { tonic: whole(song.key?.tonic, 0, 11, 'key.tonic'), minor: song.key.minor === true, fifths: whole(song.key.fifths, -7, 7, 'key.fifths') },
    notes: notes(song.notes, 'notes'),
    chords: list(song.chords ?? [], 'chords').map(c => {
      need(['', 'm', '7'].includes(c?.quality), "chords.quality doit être '', 'm' ou '7'");
      return { root: whole(c.root, 0, 11, 'chords.root'), quality: c.quality, beat: whole(c.beat, 0, MOST, 'chords.beat'), beats: whole(c.beats, 1, MOST, 'chords.beats') };
    }),
    tracks: list(song.tracks ?? [], 'tracks').map(t => {
      need(TRACKS.includes(t?.id), `tracks.id doit être ${TRACKS.join(', ')}`);
      return { id: t.id, notes: notes(t.notes, `tracks.${t.id}`) };
    }),
  };
  need(out.tracks.length <= TRACKS.length, 'trop de pistes');
  // Le cadre que laisse une correction : des mesures entières, autour de toutes les notes.
  if (song.box) {
    const begin = whole(song.box.begin, -long, LONGEST, 'box.begin'), end = whole(song.box.end, begin + long, 2 * LONGEST, 'box.end');
    need((begin - out.first * TICKS) % long === 0 && (end - begin) % long === 0, 'box doit couvrir des mesures entières');
    need(out.notes.every(n => n.at >= begin && n.at + n.ticks <= end), 'box doit contenir toutes les notes');
    out.box = { begin, end, long };
  }
  return out;
}
