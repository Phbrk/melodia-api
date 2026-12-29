// La partition posée dans une page et la lecture d'une photo, dans un vrai navigateur. `CHROMIUM` : voir page.test.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { draw } from '../partition-dessinee.mjs';

const ROOT = join(import.meta.dirname, '../..');
const server = createServer(async (q, r) => {
  const path = normalize(new URL(q.url, 'http://x').pathname);
  if (path === '/vide') return r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>x</title><div id="p"></div>');
  try { const data = await readFile(join(ROOT, path)); r.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }).end(data); } catch { r.writeHead(404).end(); }
});
let browser, page, own;
before(async () => {
  await new Promise(done => server.listen(0, done));
  own = server.address().port;
  browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' });
  page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  await page.goto(`http://localhost:${own}/vide`);
});
after(async () => { await browser?.close(); server.close(); });

test('chaque élément se cale sous sa note, et la partition se refait à la bonne largeur', async () => {
  const look = await page.evaluate(async () => {
    const { showSheet } = await import('/js/sheet.js'), box = document.querySelector('#p');
    const notes = [60, 62, 64, 65, 67, null, 72, 71, 69, 67, 66, 64].map((m, i) => {
      const el = document.createElement('span');
      el.innerHTML = `<button style="width:40px">${i}</button>`;
      return { pitches: m ? [m] : [], ticks: [24, 12, 12, 36, 24, 24, 72, 24, 48, 24, 24, 24][i], el };
    });
    const sheet = showSheet(box, { notes, meter: '4/4', tempo: 90 }), wait = () => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const gap = () => Math.max(...[...box.querySelectorAll('button')].map(b => {
      const i = b.parentElement.dataset.index, g = box.querySelector(`g[data-of="${i}"] path:last-of-type`)?.getBoundingClientRect(), r = b.getBoundingClientRect();
      return g ? Math.abs(g.x + g.width / 2 - r.x - r.width / 2) : 0;
    }));
    const see = () => ({ gap: gap(), lines: box.querySelectorAll('.m-system').length, wide: box.scrollWidth - box.clientWidth, buttons: box.querySelectorAll('button').length, ties: box.querySelectorAll('.tie').length });
    await document.fonts.ready; await wait();
    const phone = see(), first = notes[0].el;
    box.style.width = '1000px'; await wait(); await wait();
    const wide = see(), same = first.isConnected;
    sheet.setPitches(notes.map(n => n.pitches.map(p => p + 2)));
    const out = { phone, wide, same, sharps: box.querySelectorAll('svg > path').length, wrong: sheet.wrong };
    sheet.close(); box.style.width = '';
    return out;
  });
  assert.ok(look.phone.gap < 4 && look.wide.gap < 4, JSON.stringify(look));
  assert.ok(look.phone.lines > look.wide.lines && look.phone.wide <= 0);
  assert.deepEqual([look.phone.buttons, look.wide.buttons, look.same, look.wrong], [12, 12, true, 0]);
  assert.ok(look.phone.ties > 0);
});

test('une photo se lit depuis un autre site', async () => {
  const { image } = draw([[5, 5, { s: 6, kind: 'half' }, '|', 5, 5, 5, 5]]);
  const read = await page.evaluate(async ({ data, w, h, port }) => {
    const { readSheetPhoto } = await import(`http://127.0.0.1:${port}/js/sheet-photo.js`), c = new OffscreenCanvas(w, h), g = c.getContext('2d'), px = g.createImageData(w, h);
    data.forEach((v, i) => { px.data.set([v, v, v, 255], i * 4); });
    g.putImageData(px, 0, 0);
    const { staves, meter } = await readSheetPhoto(await c.convertToBlob());
    return { meter, notes: staves.map(s => s.notes.map(n => n.ticks)), low: typeof staves[0].y(100) };
  }, { data: [...image.data], w: image.w, h: image.h, port: own });
  assert.deepEqual(read, { meter: '4/4', notes: [[24, 24, 48, 24, 24, 24, 24]], low: 'number' });
});
