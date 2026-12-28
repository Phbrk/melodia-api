// La partition : des mesures complètes, puis les formats ABC, MusicXML et MIDI.
import { QUALITIES } from './harmony.js';
import { TICKS } from './quantize.js';

const FIFTHS = 'FCGDAEB', NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const mod = (a, n) => ((a % n) + n) % n;

/** Écriture d'une hauteur d'après l'armure : {letter, alter, octave}. La♯ en si majeur, si♭ en fa. */
export function spell(midi, fifths) {
  let f = fifths - 3;                                        // rang dans les quintes : fa = -1, do = 0, sol = 1
  while (mod(f * 7, 12) !== mod(midi, 12)) f++;
  const letter = FIFTHS[mod(f + 1, 7)], alter = Math.floor((f + 1) / 7);
  return { letter, alter, octave: (midi - alter - NATURAL[letter]) / 12 - 1 };
}
export function noteName(midi, fifths = 0, withOctave = true) {
  const { letter, alter, octave } = spell(midi, fifths);
  return letter + (alter > 0 ? '#' : 'b').repeat(Math.abs(alter)) + (withOctave ? octave : '');
}
export const chordName = (chord, fifths = 0) => noteName(60 + chord.root, fifths, false) + chord.quality;
export const keyName = key => noteName(60 + key.tonic, key.fifths, false) + (key.minor ? 'm' : '');

/** Altération de chaque lettre à l'armure. */
export function signature(fifths) {
  const out = {};
  for (let i = 0; i < Math.abs(fifths); i++) out[fifths > 0 ? FIFTHS[i] : FIFTHS[6 - i]] = Math.sign(fifths);
  return out;
}

/** Découpe une durée en figures simples qui laissent voir les temps. */
function figures(at, ticks, parts) {
  const known = parts === 4 ? [48, 36, 24, 18, 12, 9, 6, 3] : [48, 24, 12, 8, 4], out = [];
  while (ticks > 0) {
    const inside = at % TICKS;
    let room = inside ? Math.min(ticks, TICKS - inside) : ticks;
    if (parts === 4 && inside === 6 && [12, 18, 24].includes(ticks)) room = Math.min(ticks, 18);  // syncope
    const size = known.find(k => k <= room);
    out.push(size);
    at += size;
    ticks -= size;
  }
  return out;
}

/**
 * Les mesures d'un morceau : pour chacune, une liste de {midi, ticks, tied, from, chord}.
 * `midi` null : silence. `tied` : liée à la suivante. `from` : suite d'une liaison. `chord` : accord qui commence là.
 */
export function measures(song) {
  const { notes, size, parts, first, key } = song;
  if (!notes.length) return { bars: [], begin: 0 };
  const long = size * TICKS, origin = first * TICKS % long, last = notes.at(-1);
  const begin = Math.floor((notes[0].at - origin) / long) * long + origin;
  const end = Math.ceil((last.at + last.ticks - origin) / long) * long + origin;
  const marks = new Map();
  for (const c of song.chords) if (c.beat * TICKS < end) {
    const at = Math.max(c.beat * TICKS, begin);
    marks.set(at, chordName(c, key.fifths));
  }
  const spans = [];
  let now = begin;
  for (const n of notes) {
    if (n.at > now) spans.push([null, now, n.at]);
    spans.push([n.midi, n.at, n.at + n.ticks]);
    now = n.at + n.ticks;
  }
  if (now < end) spans.push([null, now, end]);
  const bars = Array.from({ length: (end - begin) / long }, () => []);
  for (const [midi, a, b] of spans) {
    const cuts = [a, b, ...marks.keys()].filter(c => c >= a && c <= b);
    for (let c = begin; c < b; c += long) if (c > a) cuts.push(c);
    const edges = [...new Set(cuts)].sort((x, y) => x - y), pieces = [];
    for (let i = 0; i < edges.length - 1; i++) {
      let at = edges[i];
      const whole = midi === null && edges[i + 1] - at === long;
      for (const ticks of whole ? [long] : figures((at - begin) % long, edges[i + 1] - at, parts)) { pieces.push([at, ticks]); at += ticks; }
    }
    pieces.forEach(([at, ticks], i) => bars[Math.floor((at - begin) / long)].push({
      midi, ticks, tied: midi !== null && i < pieces.length - 1, from: midi !== null && i > 0, chord: marks.get(at) ?? null,
    }));
  }
  return { bars, begin };
}

export const meterText = ({ size, parts }) => parts === 4 ? `${size}/4` : `${size * 3}/8`;
const line = text => String(text).replace(/\s+/g, ' ').trim();

/** Partition au format texte ABC. */
export function toAbc(song) {
  const { key, parts } = song, unit = parts === 4 ? 3 : 4, signed = signature(key.fifths);
  const bars = measures(song).bars.map(bar => {
    const known = {};
    let text = '', at = 0;
    for (const item of bar) {
      if (at && at % TICKS === 0) text += ' ';
      if (item.chord) text += `"${item.chord}"`;
      const length = item.ticks === unit ? '' : item.ticks / unit;
      if (item.midi === null) text += 'z' + length;
      else {
        const { letter, alter, octave } = spell(item.midi, key.fifths);
        if ((known[letter + octave] ?? signed[letter] ?? 0) !== alter) {
          text += { 0: '=', 1: '^', 2: '^^', '-1': '_', '-2': '__' }[alter];
          known[letter + octave] = alter;
        }
        text += (octave < 5 ? letter + ','.repeat(4 - octave) : letter.toLowerCase() + "'".repeat(octave - 5)) + length + (item.tied ? '-' : '');
      }
      at += item.ticks;
    }
    return text;
  });
  const lines = [];
  for (let i = 0; i < bars.length; i += 4) lines.push(bars.slice(i, i + 4).join(' | ') + (i + 4 < bars.length ? ' |' : ' |]'));
  return ['X:1', `T:${line(song.title).replace(/%/g, '')}`, `M:${meterText(song)}`, `L:1/${parts === 4 ? 16 : 8}`,
    `Q:${parts === 4 ? '1/4' : '3/8'}=${Math.round(song.tempo)}`, `K:${keyName(key)}`, ...lines].join('\n') + '\n';
}

/** Nom et points d'une figure. Sert aussi au dessin. */
export function figure(ticks, parts) {
  return (parts === 4
    ? { 48: ['whole', 0], 36: ['half', 1], 24: ['half', 0], 18: ['quarter', 1], 12: ['quarter', 0], 9: ['eighth', 1], 6: ['eighth', 0], 3: ['16th', 0] }
    : { 48: ['whole', 1], 24: ['half', 1], 12: ['quarter', 1], 8: ['quarter', 0], 4: ['eighth', 0] })[ticks];
}

const xml = text => line(text).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Partition au format MusicXML, que lisent MuseScore, Finale, Sibelius… */
export function toMusicXML(song) {
  const { key, parts, size } = song, quarter = parts === 4 ? 12 : 8;
  const kinds = { '': 'major', m: 'minor', 7: 'dominant' };
  const bars = measures(song).bars.map((bar, i) => {
    let o = `<measure number="${i + 1}">`;
    if (!i) {
      o += `<attributes><divisions>${quarter}</divisions><key><fifths>${key.fifths}</fifths><mode>${key.minor ? 'minor' : 'major'}</mode></key>`
        + `<time><beats>${parts === 4 ? size : size * 3}</beats><beat-type>${parts === 4 ? 4 : 8}</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>`
        + `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${parts === 3 ? '<beat-unit-dot/>' : ''}`
        + `<per-minute>${Math.round(song.tempo)}</per-minute></metronome></direction-type><sound tempo="${Math.round(song.tempo * TICKS / quarter)}"/></direction>`;
    }
    for (const item of bar) {
      if (item.chord) {
        const [, letter, sign, quality] = /^([A-G])(#+|b+|)(.*)$/.exec(item.chord);
        o += `<harmony><root><root-step>${letter}</root-step><root-alter>${sign[0] === 'b' ? -sign.length : sign.length}</root-alter></root><kind>${kinds[quality]}</kind></harmony>`;
      }
      const whole = item.midi === null && bar.length === 1;
      o += '<note>';
      if (item.midi === null) o += whole ? '<rest measure="yes"/>' : '<rest/>';
      else {
        const { letter, alter, octave } = spell(item.midi, key.fifths);
        o += `<pitch><step>${letter}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;
      }
      o += `<duration>${item.ticks}</duration>${item.from ? '<tie type="stop"/>' : ''}${item.tied ? '<tie type="start"/>' : ''}<voice>1</voice>`;
      if (!whole) { const [type, dots] = figure(item.ticks, parts); o += `<type>${type}</type>${'<dot/>'.repeat(dots)}`; }
      if (item.from || item.tied) o += `<notations>${item.from ? '<tied type="stop"/>' : ''}${item.tied ? '<tied type="start"/>' : ''}</notations>`;
      o += '</note>';
    }
    return o + '</measure>';
  });
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n'
    + `<score-partwise version="4.0"><work><work-title>${xml(song.title)}</work-title></work>`
    + `<part-list><score-part id="P1"><part-name>Mélodie</part-name></score-part></part-list><part id="P1">\n${bars.join('\n')}\n</part></score-partwise>\n`;
}

/** Fichier MIDI (Uint8Array) : la mélodie sur une piste, les accords sur une autre. */
export function toMidi(song) {
  const { key, parts, size } = song, { bars, begin } = measures(song), scale = parts === 4 ? 40 : 60;   // 480 divisions par noire
  const end = begin + bars.length * size * TICKS;
  const number = (n, bytes) => Array.from({ length: bytes }, (_, i) => n >> 8 * (bytes - 1 - i) & 255);
  const delta = n => { const out = [n & 127]; while (n >>= 7) out.unshift(n & 127 | 128); return out; };
  const chunk = events => {
    let now = 0;
    const body = events.sort((a, b) => a[0] - b[0] || a[1] - b[1]).flatMap(([at, , data]) => { const d = delta(at - now); now = at; return [...d, ...data]; });
    body.push(0, 0xff, 0x2f, 0);
    return [0x4d, 0x54, 0x72, 0x6b, ...number(body.length, 4), ...body];
  };
  const play = (channel, speed, groups) => groups.flatMap(([pitches, a, b]) => pitches.flatMap(p => [
    [(a - begin) * scale, 1, [0x90 | channel, p, speed]], [(b - begin) * scale, 0, [0x80 | channel, p, 0]]]));
  const head = [
    [0, 0, [0xff, 0x51, 3, ...number(Math.round(60e6 / song.tempo * (parts === 4 ? 1 : 2 / 3)), 3)]],
    [0, 0, [0xff, 0x58, 4, parts === 4 ? size : size * 3, parts === 4 ? 2 : 3, 24, 8]],
    [0, 0, [0xff, 0x59, 2, key.fifths & 255, +key.minor]]];
  const chords = song.chords.map(c => [QUALITIES[c.quality].map(d => 48 + (c.root + d) % 12), Math.max(begin, c.beat * TICKS), Math.min(end, (c.beat + c.beats) * TICKS)]).filter(c => c[2] > c[1]);
  const tracks = [head, play(0, 96, song.notes.map(n => [[n.midi], n.at, n.at + n.ticks])), play(1, 56, chords)].map(chunk);
  return Uint8Array.from([0x4d, 0x54, 0x68, 0x64, ...number(6, 4), ...number(1, 2), ...number(tracks.length, 2), ...number(480, 2), ...tracks.flat()]);
}
