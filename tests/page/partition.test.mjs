// La partition posée dans une page et la lecture d'une photo, dans un vrai navigateur. `CHROMIUM` : voir page.test.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, normalize } from 'node:path';
import { deflateSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import { chromium, webkit } from 'playwright-core';
import { sheetPdf } from '../../js/sheet-print.js';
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
  browser = process.env.MOTEUR === 'webkit' ? await webkit.launch() : await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : { channel: 'chrome' });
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

/** Un PDF fabriqué ici : une image grise par page. */
function pdfOf(images) {
  const parts = [Buffer.from('%PDF-1.4\n')], offsets = [], size = () => parts.reduce((n, p) => n + p.length, 0);
  const object = (head, body) => { offsets.push(size()); parts.push(Buffer.from(`${offsets.length} 0 obj\n<<${head}${body ? `/Length ${body.length}` : ''}>>\n`), ...(body ? [Buffer.from('stream\n'), body, Buffer.from('\nendstream\n')] : []), Buffer.from('endobj\n')); };
  object('/Type/Catalog/Pages 2 0 R');
  object(`/Type/Pages/Count ${images.length}/Kids[${images.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]`);
  images.forEach(({ data, w, h }, i) => {
    const n = 3 + i * 3, W = w / 2, H = h / 2;
    object(`/Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>`);
    object('', Buffer.from(`q ${W} 0 0 ${H} 0 0 cm /I Do Q`));
    object(`/Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceGray/BitsPerComponent 8/Filter/FlateDecode`, deflateSync(Buffer.from(data)));
  });
  const at = size();
  parts.push(Buffer.from(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${offsets.length + 1}/Root 1 0 R>>\nstartxref\n${at}\n%%EOF`));
  return Buffer.concat(parts);
}

test('un PDF de plusieurs pages se lit à la suite, depuis un autre site', async () => {
  const blank = { data: new Uint8Array(920 * 600).fill(255), w: 920, h: 600 };
  const pdf = pdfOf([blank, draw([[5, 5, 6, 6, '|', 7, 7, 7, 7]]).image, draw([[4, 4, 5, 5], [6, 6, 6, 6]]).image]);
  const read = await page.evaluate(async ({ bytes, port }) => {
    const { readSheetPhoto } = await import(`http://127.0.0.1:${port}/js/sheet-photo.js`), seen = [];
    // Sans type : certains téléphones n'en donnent pas.
    const { staves, image } = await readSheetPhoto(new Blob([Uint8Array.from(atob(bytes), c => c.charCodeAt(0))]), { onPage: (n, all) => seen.push([n, all]) });
    return { seen, tall: image.data.length === image.w * image.h, notes: staves.map(s => s.notes.map(n => n.step)), below: staves.every((s, i) => !i || s.y(100) > staves[i - 1].y(100)) };
  }, { bytes: pdf.toString('base64'), port: own });
  assert.deepEqual(read, { seen: [[0, 3], [1, 3], [2, 3], [3, 3]], tall: true, notes: [[5, 5, 6, 6, 7, 7, 7, 7], [4, 4, 5, 5], [6, 6, 6, 6]], below: true });
});

test('le fichier joint à un PDF se retrouve tel quel, depuis un autre site ; un autre fichier n’en a pas', async () => {
  const text = 'Titre: L’été à Kyïv 🎵\n\n4 -4\'\' | 5~\n', make = file => Buffer.from(sheetPdf({ title: 'Été', meter: '4/4', tempo: 90, notes: [{ pitches: [60], ticks: 96, label: { text: '4' } }], file })).toString('base64');
  const other = await browser.newPage();
  await other.goto(`http://127.0.0.1:${own}/vide`);
  const found = await other.evaluate(async ([port, files]) => {
    const { attachedFiles } = await import(`http://localhost:${port}/js/sheet-photo.js`), out = [];
    for (const f of files) out.push(await attachedFiles(new File([Uint8Array.from(atob(f), c => c.charCodeAt(0))], 'x')));
    return out;
  }, [own, [make({ name: 'appli.txt', text }), make(null), Buffer.from('4 5 6').toString('base64')]]);
  await other.close();
  assert.deepEqual(found, [[{ name: 'appli.txt', text }], [], []]);
});

test('plusieurs images se lisent à la suite, dans l’ordre de leurs noms', async () => {
  const pages = [[[4, 4, 5, 5]], [[7, 7, 6, 6]], [[5, 5, 5, 6]]].map(lines => { const { data, w, h } = draw(lines).image; return { data: Buffer.from(data).toString('base64'), w, h }; });
  const read = await page.evaluate(async ({ pages, port }) => {
    const { readSheetPhoto } = await import(`http://127.0.0.1:${port}/js/sheet-photo.js`), seen = [];
    const files = await Promise.all(pages.map(async ({ data, w, h }, i) => {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d'), px = g.createImageData(w, h);
      [...atob(data)].forEach((v, k) => { v = v.charCodeAt(0); px.data.set([v, v, v, 255], k * 4); });
      g.putImageData(px, 0, 0);
      return new File([await c.convertToBlob()], `page ${[10, 1, 2][i]}.png`, { type: 'image/png' });
    }));
    const { staves } = await readSheetPhoto(files, { onPage: (n, all) => seen.push([n, all]) });
    return { seen, notes: staves.map(s => s.notes.map(n => n.step)) };
  }, { pages, port: own });
  assert.deepEqual(read, { seen: [[0, 3], [1, 3], [2, 3], [3, 3]], notes: [[7, 7, 6, 6], [5, 5, 5, 6], [4, 4, 5, 5]] });
});

test('un PDF abîmé donne une erreur, sans bloquer la suite', async () => {
  const message = await page.evaluate(async port => {
    const { readSheetPhoto } = await import(`http://127.0.0.1:${port}/js/sheet-photo.js`);
    return readSheetPhoto(new Blob(['%PDF-1.4 rien'], { type: 'application/pdf' })).then(() => '', e => e.name);
  }, own);
  assert.ok(message);
});
