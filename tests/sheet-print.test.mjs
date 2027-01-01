// Une partition avec des trous ou des paroles dessous, en PDF.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { widthOf, wrapTo } from '../js/pdf-file.js';
import { sheetPdf } from '../js/sheet-print.js';

const notes = (n, more = {}) => Array.from({ length: n }, (_, i) => ({ pitches: i % 9 === 8 ? [] : [60 + i * 5 % 20], ticks: [24, 12, 12, 36, 16, 16, 16][i % 7], label: i % 9 === 8 ? null : { text: `t${i}`, fill: [200, 220, 240] }, under: i % 3 ? '' : `p${i}`, ...more }));
/** Le texte du fichier, après avoir vérifié sa table et la longueur de chaque objet. */
function read(pdf) {
  const text = Buffer.from(pdf).toString('latin1'), [, table] = /startxref\n(\d+)/.exec(text);
  assert.ok(text.startsWith('%PDF-') && text.startsWith('xref', +table));
  [...text.slice(+table).matchAll(/^(\d{10}) 00000 n/gm)].forEach(([, at], i) => assert.ok(text.startsWith(`${i + 1} 0 obj`, +at)));
  for (const [, length, body] of text.matchAll(/\/Length (\d+)>>\nstream\n(.*?)\nendstream/gs)) assert.equal(body.length, +length);
  assert.doesNotMatch(text, /undefined|NaN/);
  return text;
}
const pages = text => text.match(/\/Type\/Page\//g).length;
/** Chaque texte écrit : {x, y, text}. */
const written = text => [...text.matchAll(/Tf 1 0 0 -1 (-?[\d.]+) (-?[\d.]+) Tm \((.*?)\) Tj/g)].map(m => ({ x: +m[1], y: +m[2], text: m[3] }));

test('chaque étiquette et chaque parole est écrite une fois, dans la page, avec ou sans portée', () => {
  for (const meter of ['4/4', '6/8', null]) {
    const list = notes(300), text = read(sheetPdf({ title: 'Essai', notes: list, meter, tempo: 90 })), all = written(text);
    assert.ok(pages(text) > 1, String(meter));
    for (const n of list) for (const want of [n.label?.text, n.label && n.under]) if (want) {
      const found = all.filter(w => w.text === want);
      assert.equal(found.length, 1, want);
      assert.ok(found[0].x > 40 && found[0].x + widthOf(want, 12) < 556 && found[0].y < 806, `${want} ${JSON.stringify(found[0])}`);
    }
  }
});

test('titres, paroles trop longues et fin du morceau', () => {
  const list = notes(6);
  list[3].heads = [{ text: 'Refrain', strong: true }, { text: 'deux fois '.repeat(40) }];
  const text = read(sheetPdf({ title: 'L’été (cœur) ' + 'x'.repeat(200), lines: ['Si♭', ''], memo: 'a\nb', legend: [{ label: { text: '4' }, text: 'souffler' }], notes: list, meter: '3/4', tempo: 90, tail: [{ text: 'Fin' }], footer: 'bas' }));
  const all = written(text).map(w => w.text);
  for (const want of ['Refrain', 'Sib', 'a', 'b', 'souffler', 'Fin', 'bas']) assert.ok(all.includes(want), want);
});

test('sans note, le PDF reste lisible', () => {
  for (const meter of ['4/4', null]) assert.equal(pages(read(sheetPdf({ title: '', notes: [], meter, tempo: 90 }))), 1);
});

test('un texte se coupe à la largeur donnée, sans rien perdre', () => {
  const text = 'un deux trois ' + 'w'.repeat(90) + ' quatre', lines = wrapTo(text, 100, 12, 'R');
  assert.ok(lines.every(l => widthOf(l, 12, 'R') <= 100));
  assert.equal(lines.join('').replaceAll(' ', ''), text.replaceAll(' ', ''));
});
