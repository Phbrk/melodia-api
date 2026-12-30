import { idealize } from '../js/ideal.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSpectrum, peaks } from '../js/fft.js';
import { analyze, chooseHarp, HARPS, measures, meterText, changeNote, muteNote, removeNote, replaceBar, staves, toAbc, toHarpTab, toMidi, toMusicXML, toPdf, toSvg } from '../js/melodia.js';
import { moveOnStaff, spell } from '../js/score.js';
import { beatAt, timeAt } from '../js/quantize.js';
import { createResampler, resample } from '../js/sound.js';
import { readWav } from '../mesures/lire-wav.mjs';
import { perform, RATE, toWav, TUNE } from './son.mjs';

test('le son réduit au fil de l’écoute est le même que réduit d’un coup', () => {
  for (const rate of [44100, 48000, 16000, 11025]) for (const seconds of [0, .01, 1, 3.7]) {
    const x = Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => Math.sin(i * i / 9e4) * .5), live = createResampler(rate);
    for (let i = 0; i < x.length; i += 128) live.push(x.subarray(i, i + 128));
    const whole = resample(x, rate), got = live.end();
    assert.equal(got.length, whole.length, `${rate} Hz, ${seconds} s`);
    assert.ok(got.every((v, i) => Math.abs(v - whole[i]) < 1e-3), `${rate} Hz, ${seconds} s`);
  }
});

test('le spectre d’une sinusoïde a un seul sommet, à la bonne place', () => {
  const x = Float32Array.from({ length: 2048 }, (_, i) => .5 * Math.sin(2 * Math.PI * 100.3 * i / 2048)), found = peaks(createSpectrum(2048)(x, 0, new Float32Array(1025)), 1, 1024, .1);
  assert.equal(found.length, 2);
  assert.ok(Math.abs(found[0] - 100.3) < .05 && Math.abs(found[1] - .5) < .02, found.join());
});

test('changer de cadence garde la hauteur et retire ce qui est trop aigu', () => {
  const tone = hz => Float32Array.from({ length: 44100 }, (_, i) => Math.sin(2 * Math.PI * hz * i / 44100)), power = x => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  const low = resample(tone(440), 44100);
  assert.equal(low.length, 11025);
  assert.ok(Math.abs(power(low) - Math.SQRT1_2) < .01);
  assert.ok(power(resample(tone(8000), 44100)) < .01);
});

test('une gamme donne ses notes, son tempo et sa tonalité', () => {
  const song = analyze(perform(TUNE, { bass: [36, 43, 41, 36] }), RATE);
  assert.deepEqual(song.notes.map(n => n.midi), TUNE.map(n => n[0]));
  assert.ok(Math.abs(song.tempo - 120) < 2, `tempo ${song.tempo}`);
  assert.deepEqual([song.key.tonic, song.key.minor], [0, false]);
  assert.ok(song.notes.slice(0, -1).every(n => n.ticks === 12));
});

test('un enregistrement mal accordé donne les mêmes notes', () => {
  const song = analyze(perform(TUNE, { detune: .35 }), RATE);
  assert.deepEqual(song.notes.map(n => n.midi), TUNE.map(n => n[0]));
  assert.ok(Math.abs(song.tuning - 35) < 6, `${song.tuning}`);
});

test('une note rejouée est écrite deux fois, une note tenue une seule', () => {
  const song = analyze(perform([[67, 1], [67, 1], [69, 2], [67, 4], [64, 1], [64, 1], [62, 2], [60, 4]], { bass: [36] }), RATE);
  assert.deepEqual(song.notes.map(n => n.midi), [67, 67, 69, 67, 64, 64, 62, 60]);
});

test('le silence et les sons trop courts ne donnent rien', () => {
  assert.equal(analyze(new Float32Array(RATE * 5), RATE), null);
  assert.equal(analyze(perform([[60, 1]]).subarray(0, RATE), RATE), null);
});

test('un bruit sans mélodie ne fait rien échouer', () => {
  let seed = 1;
  const noise = Float32Array.from({ length: RATE * 6 }, () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5), song = analyze(noise, RATE);
  for (const f of [toAbc, toMusicXML, toMidi, toHarpTab, toSvg]) assert.doesNotThrow(() => f(song));
});

const song = (over = {}) => ({
  title: 'Essai & <co>', tempo: 100, size: 4, parts: 4, first: 0, key: { tonic: 7, minor: false, fifths: 1 }, chords: [{ root: 7, quality: '', beat: 0, beats: 8 }, { root: 2, quality: '7', beat: 8, beats: 4 }],
  notes: [[67, 12, 12], [66, 24, 12], [65, 36, 24], [67, 66, 18], [74, 84, 12], [71, 96, 48]].map(([midi, at, ticks]) => ({ midi, at, ticks })), ...over,
});

test('toutes les mesures sont pleines, quel que soit le découpage', () => {
  let seed = 7;
  const next = n => (seed = seed * 48271 % 2147483647) % n;
  for (let round = 0; round < 300; round++) {
    const parts = round % 2 ? 4 : 3, unit = 12 / parts, size = 2 + round % 3, notes = [];
    for (let at = next(20) * unit, i = 0; i < 25; i++) { const ticks = (1 + next(14)) * unit; notes.push({ midi: 55 + next(25), at, ticks }); at += ticks + (next(3) ? 0 : next(9) * unit); }
    const s = song({ parts, size, first: next(size), notes, key: { tonic: 0, minor: false, fifths: next(13) - 6 } }), { bars } = measures(s);
    for (const bar of bars) assert.equal(bar.reduce((n, i) => n + i.ticks, 0), size * 12);
    const flat = bars.flat();
    assert.deepEqual(flat.filter(i => i.pitches.length && !i.from).map(i => i.pitches[0]), notes.map(n => n.midi));
    assert.equal(flat.filter(i => i.pitches.length).reduce((n, i) => n + i.ticks, 0), notes.reduce((n, i) => n + i.ticks, 0));
    for (const f of [toMusicXML, toSvg, toAbc]) assert.doesNotMatch(f(s), /undefined|NaN/);
  }
});

test('l’écriture suit l’armure', () => {
  assert.deepEqual(spell(70, -1), { letter: 'B', alter: -1, octave: 4 });
  assert.deepEqual(spell(70, 5), { letter: 'A', alter: 1, octave: 4 });
  assert.deepEqual(spell(59, -6), { letter: 'C', alter: -1, octave: 4 });
  assert.deepEqual(spell(68, 0), { letter: 'G', alter: 1, octave: 4 });      // la sensible de la mineur
});

test('un accord bémol reste un accord bémol en MusicXML', () => {
  const text = toMusicXML(song({ key: { tonic: 3, minor: false, fifths: -3 }, chords: [{ root: 10, quality: '7', beat: 0, beats: 12 }] }));
  assert.match(text, /<root-step>B<\/root-step><root-alter>-1<\/root-alter><\/root><kind>dominant/);
});

test('le texte ABC', () => {
  assert.equal(toAbc(song()), 'X:1\nT:Essai & <co>\nM:4/4\nL:1/16\nQ:1/4=100\nK:G\n"G"z4 G4 F4 =F4- | =F4 z2G6 d4 | "D7"B16 |]\n');
});

test('le MusicXML protège le titre et compte bien', () => {
  const text = toMusicXML(song());
  assert.match(text, /Essai &amp; &lt;co&gt;/);
  assert.equal([...text.matchAll(/<duration>(\d+)/g)].reduce((s, m) => s + +m[1], 0), 3 * 48);
  assert.equal(text.match(/<tie type="start"/g).length, text.match(/<tie type="stop"/g).length);
});

test('le fichier MIDI a trois pistes et une fin pour chaque note', () => {
  const m = toMidi(song()), text = String.fromCharCode(...m);
  assert.equal(text.split('MTrk').length - 1, 3);
  assert.equal([...m].filter(b => b === 0x90).length, 6);
  assert.equal([...m].filter(b => b === 0x80).length, 6);
});

test('le PDF a une table juste, et assez de pages pour toutes les mesures', () => {
  const notes = Array.from({ length: 400 }, (_, i) => ({ midi: 55 + i * 7 % 30, at: i * 6, ticks: 6 })), count = view => {
    const text = String.fromCharCode(...toPdf({ ...tracked({ notes }), title: 'L’été (cœur) \\' }, { view })), [, table] = /startxref\n(\d+)/.exec(text);
    assert.ok(text.startsWith('%PDF-') && text.startsWith('xref', +table));
    [...text.slice(+table).matchAll(/^(\d{10}) 00000 n/gm)].forEach(([, at], i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, +at)));
    for (const [, length, body] of text.matchAll(/\/Length (\d+)>>\nstream\n(.*?)\nendstream/gs)) assert.equal(body.length, +length);
    assert.ok(text.includes('(L\\222\\351t\\351 \\050c\\234ur\\051 \\134)'));
    assert.doesNotMatch(text, /undefined|NaN/);
    return text.match(/\/Type\/Page\//g).length;
  };
  const [melody, piano] = ['melody', 'piano'].map(count);
  assert.ok(melody > 1 && piano > melody, `${melody}, ${piano}`);
});

test('la tablature garde la tonalité, ou transpose si l’harmonica est imposé', () => {
  assert.equal(chooseHarp([60, 64, 67, 72], 'C').shift % 12, 0);
  const c = song({ key: { tonic: 0, minor: false, fifths: 0 }, notes: [60, 62, 64, 65, 67].map((midi, i) => ({ midi: midi + 12, at: i * 12, ticks: i === 4 ? 24 : 12 })), chords: [] });
  assert.equal(toHarpTab(c, 'C'), 'Titre: Essai & <co>\nHarmonica: Do (C)\nPosition: 1\n\n4 -4 5 -5 | 6~\n');
  assert.equal(toHarpTab(c, 'G').split('\n').at(-2), '4 -4 5 -5 | 6~');
  assert.throws(() => toHarpTab(c, 'H'));
});

const tracked = (over = {}) => song({ beats: Array.from({ length: 13 }, (_, i) => i / 2), tracks: ['detail', 'low', 'bass'].map((id, i) => ({ id, notes: [{ midi: 80 - 20 * i, at: 0, ticks: 60 }, { midi: 81 - 20 * i, at: 60, ticks: 60 }] })), ...over });

test('l’analyse garde les autres pistes, et la basse suit la basse', () => {
  const s = analyze(perform(TUNE, { bass: [36, 43, 41, 36] }), RATE);
  assert.deepEqual(s.tracks.map(t => t.id), ['detail', 'low', 'bass']);
  assert.ok(s.tracks.every(t => t.notes.length));
  assert.ok(s.tracks[2].notes.every(n => n.midi >= 40 && n.midi < 52));
});

test('toutes les portées ont les mêmes mesures, pleines', () => {
  const s = tracked();
  for (const view of ['melody', 'piano', 'tracks']) {
    const bars = staves(s, view).map(v => measures(s, v.notes).bars);
    for (const b of bars) { assert.equal(b.length, bars[0].length); for (const bar of b) assert.equal(bar.reduce((n, i) => n + i.ticks, 0), 48); }
    assert.doesNotMatch(toSvg(s, { view, touch: true }) + toMusicXML(s, { view }), /undefined|NaN/);
    assert.equal(String.fromCharCode(...toMidi(s, { view })).split('MTrk').length - 1, { melody: 3, piano: 3, tracks: 5 }[view]);
  }
  assert.throws(() => staves(s, 'orgue'));
});

test('la main gauche joue la basse, la quinte et l’octave de l’accord, à chaque mesure', () => {
  const [, left] = staves(tracked(), 'piano');
  assert.deepEqual(left.notes.map(n => [n.pitches, n.at, n.ticks]), [[[43, 50, 55], 0, 48], [[43, 50, 55], 48, 48], [[38, 45, 50], 96, 48]]);
  assert.deepEqual(left.notes.map(n => n.third), [59, 59, 54]);
});

test('une mesure vient d’une autre piste, le reste ne bouge pas', () => {
  const s = tracked(), after = replaceBar(s, 1, 'detail');
  assert.deepEqual(after.notes.map(n => [n.midi, n.at, n.ticks]), [[67, 12, 12], [66, 24, 12], [65, 36, 12], [80, 48, 12], [81, 60, 36], [71, 96, 48]]);
  assert.deepEqual([after.notes[3].start, after.notes[3].end], [2, 2.5]);
  assert.equal(s.notes.length, 6);
  assert.throws(() => replaceBar(s, 0, 'orgue'));
});

test('glisser une note suit les degrés de la gamme', () => {
  assert.deepEqual([1, 2, 3, -1, -7].map(n => moveOnStaff(64, n, 1)), [66, 67, 69, 62, 52]);   // en sol majeur, fa est dièse
  assert.equal(moveOnStaff(71, -1, -3), 68);
  assert.equal(moveOnStaff(60, -1, 0), 59);
  assert.equal(moveOnStaff(61, 0, 0), 61);
});

test('changer et retirer une note', () => {
  const s = tracked();
  assert.equal(changeNote(s, 1, -12).notes[1].midi, 54);
  assert.deepEqual(removeNote(s, 1).notes.slice(0, 2).map(n => [n.midi, n.ticks]), [[67, 12], [65, 24]]);
  assert.equal(removeNote(s, 5).notes.length, 5);
  assert.equal(measures(removeNote(s, 5)).bars.length, measures(s).bars.length);
});

test('une valse a trois temps, un morceau à quatre temps en a quatre', () => {
  const tune = [[67, 2], [64, 1], [65, 2], [62, 1], [64, 2], [60, 1], [62, 3], [67, 2], [64, 1], [65, 2], [69, 1], [67, 2], [59, 1], [60, 3]];
  assert.equal(meterText(analyze(perform(tune, { bass: [36, 43, 36, 43, 36, 41, 43, 36], size: 3 }), RATE)), '3/4');
  assert.equal(meterText(analyze(perform(TUNE, { bass: [36, 43, 41, 36] }), RATE)), '4/4');
});

test('la mélodie résiste à un bruit de fond', () => {
  let seed = 5;
  const x = perform(TUNE, { bass: [36, 43, 41, 36] }).map(v => v + .06 * ((seed = seed * 16807 % 2147483647) / 2147483647 - .5)), found = analyze(x, RATE).notes.map(n => n.midi);
  assert.deepEqual(found, TUNE.map(n => n[0]));
});

test('la cadence du fichier ne change pas les notes', () => {
  for (const rate of [16000, 44100, 48000]) assert.deepEqual(analyze(perform(TUNE, { rate }), rate).notes.map(n => n.midi), TUNE.map(n => n[0]));
});

test('un instant et sa place sur la grille se répondent', () => {
  const grid = [.4, .9, 1.5, 1.9, 2.6];
  for (const t of [.4, .7, 1.2, 1.9, 2.5]) assert.ok(Math.abs(timeAt(grid, beatAt(grid, t)) - t) < 1e-9);
});

/** Relit un fichier MIDI : les notes [hauteur, début, durée] de chaque piste, en divisions. */
function readMidi(m) {
  const v = new DataView(m.buffer), tracks = [];
  for (let at = 14; at < m.length;) {
    const end = at + 8 + v.getUint32(at + 4), notes = [], open = {};
    let now = 0, i = at + 8;
    const number = () => { let n = 0; for (;;) { const b = m[i++]; n = n << 7 | b & 127; if (b < 128) return n; } };
    while (i < end) {
      now += number();
      const kind = m[i++];
      if (kind === 255) { i++; const n = number(); i += n; continue; }
      const midi = m[i++], loud = m[i++];
      if (kind >> 4 === 9 && loud) open[midi] = now; else { notes.push([midi, open[midi], now - open[midi]]); delete open[midi]; }
    }
    assert.deepEqual(open, {});
    tracks.push(notes);
    at = end;
  }
  return tracks;
}

test('le fichier MIDI relu redonne les notes, à leur place', () => {
  const [, melody, chords] = readMidi(toMidi(song()));
  assert.deepEqual(melody, song().notes.map(n => [n.midi, n.at * 40, n.ticks * 40]));
  assert.equal(chords.length, 3 * 4);
});

test('en MusicXML, chaque main remplit chaque mesure', () => {
  for (const view of ['melody', 'piano', 'tracks']) for (const [, bar] of toMusicXML(tracked(), { view }).matchAll(/<measure[^>]*>(.*?)<\/measure>/gs)) {
    const sum = {};
    for (const [, note] of bar.matchAll(/<note>(.*?)<\/note>/gs)) if (!note.includes('<chord/>')) { const v = /<voice>(\d)/.exec(note)[1]; sum[v] = (sum[v] ?? 0) + +/<duration>(\d+)/.exec(note)[1]; }
    assert.ok(Object.values(sum).every(n => n === 48), `${view} ${JSON.stringify(sum)}`);
  }
});

test('la tablature sort pour toutes les tonalités d’harmonica', () => {
  for (const key of HARPS) assert.match(toHarpTab(song(), key), /^Titre: .*\nHarmonica: .*\nPosition: \d+\n\n[^]*\d/);
});

test('un fichier WAV se relit', () => {
  const { rate, channels: [x] } = readWav(toWav(Float32Array.from([0, .5, -1]), 8000));
  assert.equal(rate, 8000);
  assert.deepEqual([...x].map(v => +v.toFixed(2)), [0, .5, -1]);
});

test('la mélodie proposée écarte les notes douteuses et ne touche pas aux autres', () => {
  const beats = Array.from({ length: 9 }, (_, i) => i / 2), note = (midi, at, ticks, sure = 1) => ({ midi, at, ticks, sure, volume: 20, start: at / 24, end: (at + ticks) / 24 });
  const notes = [note(72, 0, 12), note(76, 12, 12), note(61, 24, 3, .8), note(79, 27, 12), note(77, 42, 12), note(76, 54, 3), note(72, 57, 12)];
  const out = idealize({ notes, beats, parts: 4, key: { tonic: 0, minor: false }, chords: [{ root: 0, quality: '', beat: 0, beats: 8 }] });
  assert.deepEqual(out.map(n => [n.midi, n.at]), [[72, 0], [76, 12], [79, 27], [77, 42], [76, 54], [72, 57]]);   // sans le do dièse bref
  assert.equal(out[1].ticks, 15);   // le petit trou est comblé
  assert.equal(out[1].end, 27 / 24);
  assert.equal(notes[1].ticks, 12);
});

test('une note muette reste sur la partition, mais ne s’exporte pas', () => {
  const s = tracked(), quiet = muteNote(s, 1), gone = removeNote(s, 1);
  assert.equal(quiet.notes.length, 6);
  for (const make of [toAbc, toMusicXML, toMidi, toPdf, toHarpTab]) assert.deepEqual(make(quiet), make(gone));
  assert.match(toSvg(quiet, { touch: true }), /data-head="1" data-of="melody" class="muette"/);
  assert.doesNotMatch(toSvg(s, { touch: true }), /muette/);
  assert.equal(changeNote(quiet, 1, 1).notes[1].muted, true);
  assert.equal(toAbc(muteNote(quiet, 1)), toAbc(s));
});

/** Une voix qui ne tient aucune note, différente à chaque instant, par-dessus `x`. */
function rap(x, loud = .6) {
  let phase = 0, seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647, out = Float32Array.from(x);
  for (let i = 0, from = 50, to = 55, long = 1, at = 0; i < x.length; i++, at++) {
    if (at >= long) { from = 48 + 12 * random(); to = from + (random() < .5 ? -7 : 7); long = RATE * (.25 + .2 * random()); at = 0; }
    phase += 2 * Math.PI * 440 * 2 ** ((from + (to - from) * at / long - 69) / 12) / RATE;
    const edge = Math.min(1, at / 400, (long - at) / 400);
    for (let h = 1; h <= 8; h++) out[i] += loud * edge * Math.sin(h * phase) / h ** .8;
  }
  return out;
}

test('une voix qui rappe s’efface quand la musique tourne en boucle', () => {
  const riff = [[74, 1], [72, 1], [69, 1], [67, 1], [65, 2], [69, 2]], turns = Array(6).fill(riff).flat();
  const music = perform(turns, { bass: [38, 41] }), heard = analyze(rap(music), RATE), plain = analyze(music, RATE);
  const rate = s => turns.filter((n, i) => { const at = .3 + turns.slice(0, i).reduce((t, m) => t + m[1], 0) / 2; return s.some(o => o.midi === n[0] && Math.abs(o.start - at) < .1); }).length / turns.length;
  assert.equal(plain.tracks.some(t => t.id === 'voice'), false);
  assert.ok(rate(plain.notes) > .95);
  assert.ok(heard.tracks.some(t => t.id === 'voice'));
  assert.ok(rate(heard.notes) > .8, `notes retrouvées : ${rate(heard.notes)}`);
});

test('une intro douce n’est pas effacée par un refrain fort', () => {
  const x = perform([...TUNE, ...TUNE]), half = Math.floor((.3 + TUNE.length / 2) * RATE);
  const { notes } = analyze(x.map((v, i) => i < half ? v * .3 : v), RATE);
  assert.ok(notes.length >= 2 * TUNE.length - 2, `${notes.length} notes`);
});

/** Un piano grave, pédale enfoncée : chaque note résonne sur les suivantes, et son octave sonne plus fort qu'elle. `tune` : [midi, temps]. */
function pedal(tune, tempo = 100) {
  const beat = 60 / tempo, x = new Float32Array(Math.ceil((tune.reduce((s, n) => s + n[1], 0) * beat + 1) * RATE));
  let at = .3;
  for (const [midi, beats] of tune) {
    const from = Math.floor(at * RATE), hz = 440 * 2 ** ((midi - 69) / 12);
    for (let i = from; i < Math.min(x.length, from + 3 * RATE); i++) {
      const t = (i - from) / RATE, edge = Math.min(1, t / .004, (3 - t) / .5);
      [.6, 1, .2, .3, .1, .1].forEach((a, h) => { x[i] += .2 * a * edge * Math.exp(-t * .9) * Math.sin(2 * Math.PI * hz * (h + 1) * t); });
    }
    at += beats * beat;
  }
  return x;
}

test('un piano grave garde ses notes et leur octave, même quand elles résonnent', () => {
  const tune = Array(4).fill([[54, .5], [55, .5], [52, .5], [64, 2.5], [54, .5], [55, .5], [50, .5], [62, 2.5]]).flat();
  const { notes } = analyze(pedal(tune), RATE);
  let at = .3, found = 0;
  for (const [midi, beats] of tune) { if (notes.some(n => n.midi === midi && Math.abs(n.start - at) < .1)) found++; at += beats * .6; }
  assert.ok(found > .85 * tune.length, `${found} notes sur ${tune.length}`);
});
