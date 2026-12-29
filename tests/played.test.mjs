import test from 'node:test';
import assert from 'node:assert/strict';
import { followRhythm } from '../js/played.js';

const SAPIN = [1, .75, .25, 1, 1, .75, .25, 1.5, .5, .5, .5, 1, 1, 1, 1, 2, .75, .25, 1, 1, .75, .25, 1.5, .5, .5, .5, 1, 1, 1, 1, 2];
const JACQUES = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 1, 1, 2, .5, .5, .5, .5, 1, 1, .5, .5, .5, .5, 1, 1, 1, 1, 2, 1, 1, 2];
/** Une mélodie jouée à la main : `loose` déplace chaque note et fait flotter le tempo. */
function played(beats, tempo, loose = 0) {
  let seed = 7, t = .3, now = 60 / tempo;
  const off = () => (seed = seed * 16807 % 2147483647) / 2147483647 * 2 - 1;
  return beats.map(b => {
    const start = t + .02 * off() * (loose ? 1 : 0);
    now += (60 / tempo - now) * .1 + now * off() * loose / 3;
    t += b * now * (1 + off() * loose);
    return { start, end: t - .08 };
  });
}
const beats = r => r.notes.map(n => n.ticks / 24);

test('le tempo et les durées se retrouvent, du lent au rapide', () => {
  for (const tune of [SAPIN, JACQUES]) for (const tempo of [60, 80, 100, 125]) {
    const r = followRhythm({ tempo: tempo < 90 ? 75 : 105 })(played(tune, tempo));
    assert.deepEqual(beats(r), tune, `${tempo}`);
    assert.ok(Math.abs(r.tempo - tempo) <= 3, `${r.tempo} au lieu de ${tempo}`);
  }
});

test('un jeu irrégulier garde le bon rythme', () => {
  for (const tune of [SAPIN, JACQUES]) for (const tempo of [70, 100]) assert.deepEqual(beats(followRhythm()(played(tune, tempo, .1))), tune, `${tempo}`);
});

test('note par note, en direct, la fin est la même que d’un seul coup', () => {
  const all = played(SAPIN, 90, .06), live = followRhythm();
  let last;
  all.forEach((n, i) => { live([...all.slice(0, i), { ...n, end: n.start + .1 }]); last = live(all.slice(0, i + 1)); });
  assert.deepEqual(last, followRhythm()(all));
});

test('les silences s’écrivent, pas les respirations, et un arrêt fait repartir sur un temps', () => {
  const s = .6, at = [0, 1, 2, 4, 5, 6, 7], notes = at.map(b => ({ start: b * s, end: b * s + .5 }));
  assert.deepEqual(followRhythm()(notes).notes[2], { ticks: 24, rest: 24 });
  assert.deepEqual(followRhythm()(at.map((_, i) => ({ start: i * s, end: i * s + .4 }))).notes.map(n => n.rest), at.map(() => 0));
  const stopped = followRhythm()([...notes, ...notes.map(n => ({ start: n.start + 17.13, end: n.end + 17.13 }))]).notes;
  assert.deepEqual(stopped.map(n => n.ticks), Array(14).fill(24));
  assert.equal(stopped[6].rest, 0);
});

test('un tempo connu est suivi', () => {
  const steady = Array.from({ length: 8 }, (_, i) => ({ start: i * .5, end: i * .5 + .45 }));
  assert.equal(followRhythm({ tempo: 120, sure: true })(steady).notes[0].ticks, 24);
  assert.equal(followRhythm({ tempo: 60, sure: true })(steady).notes[0].ticks, 12);
  assert.deepEqual(followRhythm({ tempo: 77 })([]), { tempo: 77, notes: [] });
});
