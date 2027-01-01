// Les durées écrites et la lecture d'une partition.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { barTicks, beamGroups, cutBars, fifthsOf, figureName, figuresOf, QUARTER } from '../js/figures.js';
import { joinPages, rekey, readSheet, wrongBars } from '../js/omr.js';
import { draw } from './partition-dessinee.mjs';

const list = text => { // « 1 1/2 | 2 / 1 » : durées en noires, barres, fins de ligne, « [ » pour une nouvelle partie
  const out = [], next = {};
  for (const w of text.split(' ')) {
    if (w === '|') next.bar = true; else if (w === '/') next.line = true; else if (w === '[') next.title = true;
    else { const [a, b = 1] = w.split('_').map(Number); out.push({ ticks: a * QUARTER / b, ...next }); for (const k in next) delete next[k]; }
  }
  return out;
};
const show = bars => bars.map(b => b.items.map(i => `${i.index}:${i.figure.ticks}${i.tied ? '-' : ''}`).join(' ') + (b.wrong ? ' !' : '')).join(' | ');

test('une durée se découpe en figures connues', () => {
  assert.deepEqual(figuresOf(60).map(f => f.ticks), [48, 12]);
  assert.deepEqual(figuresOf(8).map(f => figureName(f)), ['croche en triolet']);
  assert.equal(figureName(figuresOf(36)[0], 'en'), 'quarter, dotted');
  assert.deepEqual([barTicks('3/4'), barTicks('6/8'), barTicks('2/2')], [72, 72, 96]);
});

test('sans barre écrite, les mesures tombent d’elles-mêmes et une note trop longue est liée', () => {
  assert.equal(show(cutBars(list('1 1 1 2 1'), '4/4')), '0:24 1:24 2:24 3:24- | 3:24 4:24');
});

test('une levée, une phrase qui passe à la ligne et une mesure fausse', () => {
  const bars = cutBars(list('1 | 1 1 1 | 1 1 / 1 | 1 1 | 3'), '3/4');
  assert.equal(show(bars), '0:24 | 1:24 2:24 3:24 | 4:24 5:24 6:24 | 7:24 8:24 ! | 9:72');
  assert.equal(bars[0].at, 48);
  assert.equal(show(cutBars(list('1 | 1 1 1 / 1 1 1 | 3'), '3/4')), '0:24 | 1:24 2:24 3:24 | 4:24 5:24 6:24 | 7:72');
});

test('une note qui déborde sur la mesure d’après s’y prolonge, une nouvelle partie ferme la sienne', () => {
  assert.equal(show(cutBars(list('1 3 | 2 | 3'), '3/4')), '0:24 1:48- | 1:24 2:48 | 3:72');
  assert.equal(show(cutBars(list('1 1 [ 1 1 1'), '3/4')), '0:24 1:24 | 2:24 3:24 4:24');
});

test('une note tenue remplit les mesures entières qu’elle traverse, même à la fin du morceau', () => {
  assert.equal(show(cutBars(list('1 1 5 | 2 | 3'), '3/4')), '0:24 1:24 2:24- | 2:72- | 2:24 3:48 | 4:72');
  assert.equal(show(cutBars(list('1 1 1 | 6'), '3/4')), '0:24 1:24 2:24 | 3:72- | 3:72');
  assert.equal(show(cutBars(list('1 1 2 | 3'), '3/4')), '0:24 1:24 2:48 ! | 3:72');
});

test('croches reliées par temps, armure la plus simple', () => {
  const [bar] = cutBars(list('1_2 1_2 1 1_2 1_2 1_2 1_2'), '4/4');
  assert.deepEqual(beamGroups(bar.items, 0, '4/4').map(g => g.items.length), [2, 1, 2, 2]);
  const [six] = cutBars(list('1_2 1_2 1_2 1_2 1_2 1_2'), '6/8');
  assert.deepEqual(beamGroups(six.items, 0, '6/8').map(g => g.items.length), [3, 3]);
  assert.deepEqual([fifthsOf([60, 64, 67]), fifthsOf([67, 71, 74, 66]), fifthsOf([65, 70, 63])], [0, 1, -2]);
});

const TUNE = [[2, '|', 5, 5, 5, 6, '|', 7, 7, 7, '_', '_', 7], [6, 7, 8, '|', 4, 6, 5, '_', '_', 2], [5, 5, 5, 6, '|', 7, 7, 7, '_', '_', 7], [6, 7, 8, '|', 4, 6, 5]];
for (const [name, how] of [['bien à plat', {}], ['un peu penchée', { tilt: .015 }], ['mal éclairée', { shade: .4 }]]) {
  test(`partition dessinée, ${name}`, () => {
    const { image, at } = draw(TUNE, how), r = readSheet(image);
    assert.deepEqual(r.staves.map(s => s.notes.map(n => n.step)), at);
    assert.ok(r.staves.every(s => s.notes.every(n => n.ticks === 24)));
    assert.equal(r.sharps, 0);
  });
}

for (const [name, how] of [['bien à plat', {}], ['un peu penchée', { tilt: .015 }]]) {
  test(`durées et silences, ${name}`, () => {
    const { image } = draw([[{ beam: [5, 6] }, 7, { s: 7, kind: 'half' }, '|', { s: 5, dot: true }, { beam: [6, 6, 6, 6, 6], two: false }], [{ rest: 'half' }, { beam: [7, 7, 7, 7], two: true }, 5]], how), { staves } = readSheet(image);
    assert.deepEqual(staves.flatMap(s => s.notes).map(n => n.ticks), [12, 12, 24, 48, 36, 12, 12, 12, 12, 12, 6, 6, 6, 6, 24]);
    assert.deepEqual(staves.flatMap(s => s.rests).map(r => r.ticks), [48]);
  });
}

test('mesure devinée, pause d’une mesure entière et triolet', () => {
  const three = [5, 5, 5], r = readSheet(draw([[...three, '|', ...three, '|', { beam: [5, 6, 7] }, 5, 5], [...three, '|', { rest: 'whole' }, '|', ...three]]).image);
  assert.equal(r.meter, '3/4');
  assert.deepEqual(r.staves[0].notes.slice(6).map(n => n.ticks), [8, 8, 8, 24, 24]);
  assert.deepEqual(r.staves[1].rests.map(x => x.ticks), [72]);
  assert.deepEqual(wrongBars(r.staves, r.meter), []);
  assert.equal(wrongBars(r.staves, '4/4').length, 4);
});

test('petite image du web, aux lignes plus fines qu’un pixel', () => {
  const { image, at } = draw(TUNE, { small: .25 }), r = readSheet(image);
  assert.ok(image.w < 250);
  assert.deepEqual(r.staves.map(s => s.notes.map(n => n.step)), at);
  assert.ok(r.staves.every(s => s.notes.every(n => n.ticks === 24)));
});

for (const small of [1, .25]) test(`d’un accord, il reste la note du haut${small < 1 ? ', petite image' : ''}`, () => {
  const { image } = draw([[{ s: 8, under: [6] }, 7, 7, 5, '|', { s: 7, kind: 'half', under: [4] }, { s: 9, under: [7] }, 5]], { small }), [staff] = readSheet(image).staves;
  assert.deepEqual(staff.notes.map(n => [n.step, n.ticks]), [[8, 24], [7, 24], [7, 24], [5, 24], [7, 48], [9, 24], [5, 24]]);
  // Les autres notes de l'accord restent à part, pour qui sait les jouer.
  assert.deepEqual(staff.notes.map(n => n.under ?? null), [[{ step: 6, acc: null }], null, null, null, [{ step: 4, acc: null }], [{ step: 7, acc: null }], null]);
});

test('capture d’écran aux lignes pâles : toutes les portées, les accords empilés et l’armure', () => {
  const chords = [{ s: 6, under: [4, 2] }, { s: 6, under: [4, 2] }, { s: 7, under: [4, 2] }, { s: 3, under: [1, -1] }];
  const lines = [['dièses', ...chords, '|', { s: 4, kind: 'half', under: [2, 0] }, { s: 6, kind: 'half', under: [4] }, '|', { s: 5, kind: 'whole', under: [3, 0] }], ['dièses', 5, 6, 7, 5, '|', ...chords]];
  for (const small of [.5, .55, .6, .65]) {
    const { image, at } = draw(lines, { small, thin: true }), r = readSheet(image);
    assert.deepEqual(r.staves.map(s => s.notes.map(n => n.step)), at);
    assert.deepEqual(r.staves[0].notes.map(n => (n.under ?? []).map(u => u.step)), lines[0].filter(n => n.s).map(n => n.under));
    assert.deepEqual(r.staves[0].notes.map(n => n.ticks), [24, 24, 24, 24, 48, 48, 96]);
    assert.deepEqual([r.sharps, r.staves.map(s => s.bars.length)], [2, [2, 1]]);
  }
});

test('une portée qui passe de la clé de fa à la clé de sol se lit en deux morceaux', () => {
  const { staves } = readSheet(draw([['fa', 4, 5, 6, 5, 'sol', '|', 7, 6, 5, 6, '|', 7, 7]]).image);
  assert.deepEqual(staves.map(s => [s.clef, s.notes.map(n => n.step)]), [['fa', [4, 5, 6, 5]], ['sol', [7, 6, 5, 6, 7, 7]]]);
});

test('l’espace entre deux barres de croches n’est pas une blanche', () => {
  // Deux notes hautes, hampes vers le bas : l'espace blanc entre leurs barres a presque la forme d'une tête.
  for (const steps of [[8, 8], [9, 8], [8, 9], [7, 7, 7, 7]]) {
    const { staves } = readSheet(draw([[{ beam: steps, two: true }, 5, 5, 5]]).image);
    assert.deepEqual(staves[0].notes.map(n => n.step), [...steps, 5, 5, 5]);
  }
});

test('plusieurs pages et une armure commune : l’accord garde ses hauteurs', () => {
  const s = { clef: 'sol', x0: 0, x1: 100, bars: [], rests: [], notes: [{ x: 10, step: 8, acc: null, ticks: 24, under: [{ step: 5, acc: null }, { step: 1, acc: null }] }] };
  rekey(s, 0, 1);
  assert.deepEqual([s.notes[0].acc, s.notes[0].under.map(n => n.acc)], [0, [null, 0]]);
});

test('trois doubles croches de trop : un triolet', () => {
  const r = readSheet(draw([[5, 5, 5, 5, '|', { beam: [5, 6, 7], two: true }, { beam: [5, 5] }, 5, 5, '|', 5, 5, 5, 5]]).image);
  assert.deepEqual(r.staves[0].notes.slice(4, 9).map(n => n.ticks), [6, 6, 6, 12, 12]);
});

test('plusieurs pages se suivent, avec une seule armure', () => {
  const page = (lines, sharps) => {
    const { image, staves, meter } = readSheet(draw(lines).image);
    return { image, sharps, meter, staves: staves.map(({ y, ...s }) => ({ ...s, ys: Array.from({ length: Math.ceil(image.w / 8) + 1 }, (_, i) => y(i * 8)) })) };
  };
  const one = page([[5, 5, 5, 6], [7, 7, 7, 7]], 1), two = page([[8, 8, 5, 8]], 0), low = two.staves[0].ys[20], both = joinPages([one, two]);
  assert.equal(joinPages([two]), two);
  assert.deepEqual([both.sharps, both.staves.length, both.image.h, both.image.data.length], [1, 3, one.image.h + two.image.h, both.image.w * both.image.h]);
  assert.equal(both.staves[2].ys[20], low + one.image.h);
  // Le fa naturel de la deuxième page le reste : l'armure commune a un fa dièse.
  assert.deepEqual(both.staves[2].notes.map(n => [n.step, n.acc]), [[8, 0], [8, null], [5, null], [8, null]]);
});

const tie = (s, more) => ({ s, tie: true, ...more }), read = lines => how => readSheet(draw(lines, how).image).staves.map(s => s.notes.map(n => n.step + (n.tied ? '_' : '')).join(' ')).join(' / ');
const LOOKS = [{}, { tilt: .012, shade: .35 }, { small: .55, thin: true }];

test('une liaison entre deux notes de même hauteur les joint, même par-dessus une barre', () => {
  const ties = read([[5, tie(8), tie(8), 8, '|', tie(6), 6, tie(2), 2], [5, 5, 5, tie(8), '|', tie(8, { kind: 'half' }), '|', 8, 5]]);
  for (const how of LOOKS) assert.equal(ties(how), '5 8_ 8_ 8 6_ 6 2_ 2 / 5 5 5 8_ 8_ 8 5', JSON.stringify(how));
});

test('une liaison par-dessus une barre, sous la portée, et un petit arc bien rond', () => {
  const image = lines => readSheet(draw(lines).image).staves.map(s => [s.notes.map(n => n.step + (n.tied ? '_' : '')).join(' '), s.bars.length]);
  assert.deepEqual(image([[5, 5, tie(1, { kind: 'half' }), '|', { s: 1, kind: 'whole' }, '|', 5, { s: 5, kind: 'half' }]]), [['5 5 1_ 1 5 5', 2]]);
  // Le même, qui s'élève d'un interligne et demi et croise la ligne du haut.
  for (const how of [{}, { small: .55, thin: true }]) assert.match(readSheet(draw([[5, 7, tie(6, { round: true }), { s: 6, kind: 'half' }, 5, 5]], how).image).staves[0].notes.map(n => n.step + (n.tied ? '_' : '')).join(' '), /^5 7 6_ 6 5 5$/);
});

test('une liaison au bout de la portée continue sur la suivante', () => {
  const ends = read([[5, 6, 7, 5, '|', 5, 6, 7, '_', '_', '_', tie(8)], [8, 5, 6, '|', 6, 5, 5, '_', '_', '_', '_', 5]]);
  for (const how of LOOKS) assert.equal(ends(how), '5 6 7 5 5 6 7 8_ / 8 5 6 6 5 5 5', JSON.stringify(how));
});

test('un arc entre deux hauteurs différentes, ou aucune liaison : rien n’est joint', () => {
  const slurs = read([[tie(5), 6, tie(7), 5, 3, '|', 5, 5, 8, 8], TUNE[0]]);
  for (const how of [...LOOKS, { small: .25 }]) assert.ok(!slurs(how).includes('_'), JSON.stringify(how));
});

test('une page blanche ne donne aucune note', () => {
  assert.equal(readSheet({ data: new Uint8Array(800 * 600).fill(235), w: 800, h: 600 }).staves.length, 0);
});
