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

/** La hauteur située `count` degrés plus haut (ou plus bas) sur la portée, avec les altérations de l'armure. */
export function moveOnStaff(midi, count, fifths) {
  if (!count) return midi;
  const { letter, octave } = spell(midi, fifths), degree = octave * 7 + 'CDEFGAB'.indexOf(letter) + count, name = 'CDEFGAB'[(degree % 7 + 7) % 7];
  return 12 * (Math.floor(degree / 7) + 1) + [0, 2, 4, 5, 7, 9, 11]['CDEFGAB'.indexOf(name)] + (signature(fifths)[name] ?? 0);
}

const pitchesOf = n => n.pitches ?? [n.midi];

/** De quelle subdivision à quelle subdivision va la partition, en mesures entières. Toutes les pistes partagent ce cadre. */
export function frame(song) {
  if (song.box) return song.box;
  const { size, first } = song, long = size * TICKS, origin = first * TICKS % long;
  const all = [song.notes, ...(song.tracks ?? []).filter(t => t.id !== 'bass').map(t => t.notes)].flat();
  if (!all.length) return null;
  const from = Math.min(...all.map(n => n.at)), to = Math.max(...all.map(n => n.at + n.ticks));
  return { begin: Math.floor((from - origin) / long) * long + origin, end: Math.ceil((to - origin) / long) * long + origin, long };
}

/**
 * Les mesures d'une piste (la mélodie sans précision) : pour chacune, une liste de {pitches, ticks, tied, from, chord, note}.
 * `pitches` vide : silence. `tied` : liée à la suivante. `from` : suite d'une liaison. `chord` : accord qui commence là.
 * `note` : rang de la note dans la piste.
 */
export function measures(song, notes = song.notes, { chords = notes === song.notes } = {}) {
  const { parts, key } = song, box = frame(song);
  if (!box) return { bars: [], begin: 0 };
  const { begin, end, long } = box, marks = new Map(), spans = [];
  if (chords) for (const c of song.chords) if (c.beat * TICKS < end && (c.beat + c.beats) * TICKS > begin) marks.set(Math.max(c.beat * TICKS, begin), chordName(c, key.fifths));
  let now = begin;
  notes.forEach((n, i) => {
    const a = Math.max(n.at, now), b = Math.min(n.at + n.ticks, end);
    if (b <= a) return;
    if (a > now) spans.push([[], now, a]);
    spans.push([pitchesOf(n), a, b, i]);
    now = b;
  });
  if (now < end) spans.push([[], now, end]);
  const bars = Array.from({ length: (end - begin) / long }, () => []);
  for (const [pitches, a, b, note = -1] of spans) {
    const cuts = [a, b, ...marks.keys()].filter(c => c >= a && c <= b), sounds = pitches.length > 0;
    for (let c = begin; c < b; c += long) if (c > a) cuts.push(c);
    const edges = [...new Set(cuts)].sort((x, y) => x - y), pieces = [];
    for (let i = 0; i < edges.length - 1; i++) {
      let at = edges[i];
      const whole = !sounds && edges[i + 1] - at === long;
      for (const ticks of whole ? [long] : figures((at - begin) % long, edges[i + 1] - at, parts)) { pieces.push([at, ticks]); at += ticks; }
    }
    pieces.forEach(([at, ticks], i) => bars[Math.floor((at - begin) / long)].push({
      pitches, ticks, note, tied: sounds && i < pieces.length - 1, from: sounds && i > 0, chord: marks.get(at) ?? null,
    }));
  }
  return { bars, begin };
}

/**
 * L'accompagnement d'une main, pour un piano, rejoué à chaque mesure : la basse, la quinte et l'octave de l'accord, ce qu'une main attrape.
 * `third` : la tierce, une octave plus haut. Hors de portée de la main, elle n'est pas écrite ; la lecture l'ajoute pour qu'on entende l'accord.
 */
export function leftHand(song) {
  const box = frame(song), out = [];
  if (box) for (const c of song.chords) {
    const root = 36 + c.root % 12, end = Math.min(box.end, (c.beat + c.beats) * TICKS);
    for (let at = Math.max(box.begin, c.beat * TICKS); at < end;) {
      const next = Math.min(end, box.begin + (Math.floor((at - box.begin) / box.long) + 1) * box.long);
      out.push({ pitches: [root, root + 7, root + 12], third: root + 12 + QUALITIES[c.quality][1], at, ticks: next - at });
      at = next;
    }
  }
  return out;
}

export const TRACK_NAMES = { melody: 'Mélodie', detail: 'Tout le détail', low: 'Voix du dessous', bass: 'Basse', voice: 'Voix', left: 'Main gauche' };

/**
 * Les portées d'une présentation : [{id, name, clef, notes, chords}].
 * `view` : 'melody', la mélodie seule ; 'piano', mélodie à droite, basse et accords à gauche ; 'tracks', toutes les pistes.
 */
export function staves(song, view = 'melody') {
  const melody = { id: 'melody', clef: 'sol', notes: song.notes, chords: true };
  const more = { melody: [], piano: [{ id: 'left', clef: 'fa', notes: view === 'piano' ? leftHand(song) : [] }], tracks: (song.tracks ?? []).map(t => ({ id: t.id, clef: t.id === 'bass' ? 'fa' : 'sol', notes: t.notes })) }[view];
  if (!more) throw new Error(`Présentation inconnue : ${view}`);
  return [melody, ...more].map(s => ({ chords: false, ...s, name: s.id === 'melody' && view === 'piano' ? 'Main droite' : TRACK_NAMES[s.id] }));
}

/** Le morceau sans ses notes muettes : ce qui part dans les fichiers et la tablature. */
export const audible = song => song.notes.some(n => n.muted) ? { ...song, box: frame(song), notes: song.notes.filter(n => !n.muted) } : song;

export const meterText = ({ size, parts }) => parts === 4 ? `${size}/4` : `${size * 3}/8`;
const line = text => String(text).replace(/\s+/g, ' ').trim();

/** Partition au format texte ABC : la mélodie et le nom des accords. */
export function toAbc(whole) {
  const song = audible(whole), { key, parts } = song, unit = parts === 4 ? 3 : 4, signed = signature(key.fifths);
  const bars = measures(song).bars.map(bar => {
    const known = {};
    let text = '', at = 0;
    for (const item of bar) {
      if (at && at % TICKS === 0) text += ' ';
      if (item.chord) text += `"${item.chord}"`;
      const length = item.ticks === unit ? '' : item.ticks / unit;
      if (!item.pitches.length) text += 'z' + length;
      else {
        const { letter, alter, octave } = spell(item.pitches[0], key.fifths);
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

/** Partition au format MusicXML, que lisent MuseScore, Finale, Sibelius… `view` : voir `staves`. */
export function toMusicXML(edited, { view = 'melody' } = {}) {
  const song = audible(edited), { key, parts, size } = song, quarter = parts === 4 ? 12 : 8, kinds = { '': 'major', m: 'minor', 7: 'dominant' }, all = staves(song, view);
  // Les deux mains du piano sont une seule partie, à deux portées.
  const groups = view === 'piano' ? [{ name: 'Piano', staves: all }] : all.map(s => ({ name: s.name, staves: [s] }));
  const write = (bar, staff, several) => bar.map(item => {
    let o = '';
    const where = `<voice>${staff}</voice>`, last = several ? `<staff>${staff}</staff>` : '', whole = !item.pitches.length && bar.length === 1;
    if (item.chord) {
      const [, letter, sign, quality] = /^([A-G])(#+|b+|)(.*)$/.exec(item.chord);
      o += `<harmony><root><root-step>${letter}</root-step><root-alter>${sign[0] === 'b' ? -sign.length : sign.length}</root-alter></root><kind>${kinds[quality]}</kind></harmony>`;
    }
    const [type, dots] = whole ? [] : figure(item.ticks, parts), shape = whole ? '' : `<type>${type}</type>${'<dot/>'.repeat(dots)}`;
    if (!item.pitches.length) return `${o}<note>${whole ? '<rest measure="yes"/>' : '<rest/>'}<duration>${item.ticks}</duration>${where}${shape}${last}</note>`;
    item.pitches.forEach((midi, i) => {
      const { letter, alter, octave } = spell(midi, key.fifths);
      o += `<note>${i ? '<chord/>' : ''}<pitch><step>${letter}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`
        + `<duration>${item.ticks}</duration>${item.from ? '<tie type="stop"/>' : ''}${item.tied ? '<tie type="start"/>' : ''}${where}${shape}${last}`
        + (item.from || item.tied ? `<notations>${item.from ? '<tied type="stop"/>' : ''}${item.tied ? '<tied type="start"/>' : ''}</notations>` : '') + '</note>';
    });
    return o;
  }).join('');
  const clef = (s, i, several) => `<clef${several ? ` number="${i + 1}"` : ''}><sign>${s.clef === 'fa' ? 'F' : 'G'}</sign><line>${s.clef === 'fa' ? 4 : 2}</line></clef>`;
  const body = groups.map((g, p) => {
    const several = g.staves.length > 1, columns = g.staves.map(s => measures(song, s.notes, { chords: s.chords }).bars);
    const bars = columns[0].map((_, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>${quarter}</divisions><key><fifths>${key.fifths}</fifths><mode>${key.minor ? 'minor' : 'major'}</mode></key>`
      + `<time><beats>${parts === 4 ? size : size * 3}</beats><beat-type>${parts === 4 ? 4 : 8}</beat-type></time>${several ? `<staves>${g.staves.length}</staves>` : ''}${g.staves.map((s, j) => clef(s, j, several)).join('')}</attributes>`
      + (p ? '' : `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit>${parts === 3 ? '<beat-unit-dot/>' : ''}`
        + `<per-minute>${Math.round(song.tempo)}</per-minute></metronome></direction-type><sound tempo="${Math.round(song.tempo * TICKS / quarter)}"/></direction>`)}`
      + columns.map((c, j) => (j ? `<backup><duration>${size * TICKS}</duration></backup>` : '') + write(c[i], j + 1, several)).join('') + '</measure>');
    return `<part id="P${p + 1}">\n${bars.join('\n')}\n</part>`;
  });
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n'
    + `<score-partwise version="4.0"><work><work-title>${xml(song.title)}</work-title></work>`
    + `<part-list>${groups.map((g, p) => `<score-part id="P${p + 1}"><part-name>${g.name}</part-name></score-part>`).join('')}</part-list>${body.join('\n')}</score-partwise>\n`;
}

/** Fichier MIDI (Uint8Array), une piste par portée. `view` : voir `staves` ; 'melody' y ajoute les accords. */
export function toMidi(whole, { view = 'melody' } = {}) {
  const song = audible(whole), { key, parts, size } = song, { begin, end } = frame(song) ?? { begin: 0, end: 0 }, scale = parts === 4 ? 40 : 60;   // 480 divisions par noire
  const number = (n, bytes) => Array.from({ length: bytes }, (_, i) => n >> 8 * (bytes - 1 - i) & 255);
  const delta = n => { const out = [n & 127]; while (n >>= 7) out.unshift(n & 127 | 128); return out; };
  const chunk = events => {
    let now = 0;
    const body = events.sort((a, b) => a[0] - b[0] || a[1] - b[1]).flatMap(([at, , data]) => { const d = delta(at - now); now = at; return [...d, ...data]; });
    body.push(0, 0xff, 0x2f, 0);
    return [0x4d, 0x54, 0x72, 0x6b, ...number(body.length, 4), ...body];
  };
  const play = (channel, speed, notes) => notes.flatMap(n => {
    const a = Math.max(begin, n.at), b = Math.min(end, n.at + n.ticks);
    return b <= a ? [] : pitchesOf(n).flatMap(p => [[(a - begin) * scale, 1, [0x90 | channel, p, speed]], [(b - begin) * scale, 0, [0x80 | channel, p, 0]]]);
  });
  const head = [
    [0, 0, [0xff, 0x51, 3, ...number(Math.round(60e6 / song.tempo * (parts === 4 ? 1 : 2 / 3)), 3)]],
    [0, 0, [0xff, 0x58, 4, parts === 4 ? size : size * 3, parts === 4 ? 2 : 3, 24, 8]],
    [0, 0, [0xff, 0x59, 2, key.fifths & 255, +key.minor]]];
  const lines = staves(song, view === 'melody' ? 'piano' : view);
  if (view === 'melody') for (const c of lines[1].notes) c.pitches.push(c.third);   // personne n'a à le jouer d'une main : l'accord est complet
  const tracks = [head, ...lines.map((s, i) => play(i, i ? 60 : 96, s.notes))].map(chunk);
  return Uint8Array.from([0x4d, 0x54, 0x68, 0x64, ...number(6, 4), ...number(1, 2), ...number(tracks.length, 2), ...number(480, 2), ...tracks.flat()]);
}
