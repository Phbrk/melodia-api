// D'une photo ou d'un PDF de partition imprimée à ses notes et à leurs durées. Le fichier ne quitte pas l'appareil.
import { joinPages } from './omr.js';

const BIGGEST = 2600;                                          // pixels : au-delà, la lecture est plus lente sans être meilleure
const PDF_SIZE = 2300;                                         // grand côté d'une page de PDF, dessinée à la taille qu'on veut
const TOGETHER = 2;                                            // pages lues en même temps

const isPdf = async file => file.type === 'application/pdf' || new TextDecoder('latin1').decode(await file.slice(0, 1024).arrayBuffer()).includes('%PDF-');

function blank(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.round(w); c.height = Math.round(h);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  return g;
}

async function drawPhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, BIGGEST / Math.max(bmp.width, bmp.height)), g = blank(bmp.width * k, bmp.height * k);
  g.drawImage(bmp, 0, 0, g.canvas.width, g.canvas.height);
  bmp.close();
  return g;
}

/** Ouvre un PDF avec pdf.js, téléchargé seulement ici (environ 550 Ko compressés). */
async function openPdf(file) {
  const pdf = await import('./pdf/pdf.min.mjs');
  pdf.GlobalWorkerOptions.workerSrc = new URL('./pdf/pdf.worker.min.mjs', import.meta.url).href;
  return pdf.getDocument({ data: await file.arrayBuffer(), wasmUrl: new URL('./pdf/', import.meta.url).href, verbosity: 0 });
}

async function drawPage(doc, number) {
  const page = await doc.getPage(number), one = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: PDF_SIZE / Math.max(one.width, one.height) });
  const g = blank(viewport.width, viewport.height);
  await page.render({ canvas: g.canvas, canvasContext: g, viewport }).promise;
  page.cleanup();
  return g;
}

/** Lit une image dessinée, à l'écart de l'écran. */
async function read(g) {
  const { width: w, height: h } = g.canvas, px = g.getImageData(0, 0, w, h).data, data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11;
  g.canvas.width = g.canvas.height = 0;                        // rend tout de suite la mémoire, comptée sur un téléphone
  // Un worker doit venir du site qui l'ouvre : ce petit module local permet de lire une partition depuis un autre site.
  const url = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL('./omr-worker.js', import.meta.url).href)};`], { type: 'text/javascript' }));
  const worker = new Worker(url, { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = e => e.data.error ? reject(new Error(e.data.error)) : resolve(e.data);
      worker.onerror = () => reject(new Error("La lecture n'a pas pu démarrer"));
      worker.postMessage({ data, w, h }, [data.buffer]);
    });
  } finally { worker.terminate(); URL.revokeObjectURL(url); }
}

/** Les pages d'un fichier, à dessiner une par une : {pages: [() => dessin], close}. */
async function pagesOf(file) {
  if (!await isPdf(file)) return { pages: [() => drawPhoto(file)], close() {} };
  const task = await openPdf(file);
  try {
    const doc = await task.promise;
    return { pages: Array.from({ length: doc.numPages }, (_, i) => () => drawPage(doc, i + 1)), close: () => task.destroy() };
  } catch (e) { await task.destroy(); throw e; }
}

/** Les fichiers texte joints à un PDF, comme ceux de `sheetPdf` : une promesse de [{name, text}], vide pour tout autre fichier. */
export async function attachedFiles(file) {
  if (!await isPdf(file)) return [];
  const task = await openPdf(file), out = [];
  try {
    const doc = await task.promise;
    for (const [id, { filename }] of await doc.getAttachments() ?? []) {
      const data = /\.txt$/i.test(filename) && await doc.getAttachmentContent(id);
      if (data) out.push({ name: filename, text: new TextDecoder().decode(data) });
    }
  } finally { await task.destroy(); }
  return out;
}

/** Les fichiers dans l'ordre de leurs noms, page 2 avant page 10 : un téléphone les donne souvent dans le désordre. */
const inOrder = files => [...files].sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', undefined, { numeric: true }));

/**
 * Lit une image ou un PDF, dont toutes les pages à la suite. `files` : un fichier, ou plusieurs, lus dans l'ordre de leurs noms.
 * Rend une promesse de {image, staves, sharps, meter}, décrits dans `omr.js`.
 * Une portée donne `y(x)`, sa ligne du bas. `onPage(lues, total)` suit la lecture d'un PDF ou de plusieurs fichiers.
 */
export async function readSheetPhoto(files, { onPage } = {}) {
  const list = files instanceof Blob ? [files] : inOrder(files), open = [], found = [];
  try {
    for (const file of list) open.push(await pagesOf(file));
    const pages = open.flatMap(o => o.pages), told = pages.length > 1 || await isPdf(list[0]);
    let next = 0, done = 0;
    if (told) onPage?.(0, pages.length);
    const line = async () => {
      while (next < pages.length) {
        const i = next++;
        found[i] = await read(await pages[i]());
        if (told) onPage?.(++done, pages.length);
      }
    };
    await Promise.all(Array.from({ length: TOGETHER }, line));
  } finally { await Promise.all(open.map(o => o.close())); }
  // Une page de garde ou de texte n'a pas de portée.
  const music = found.filter(p => p.staves.length), r = joinPages(music.length ? music : found.slice(0, 1));
  for (const s of r.staves) s.y = x => s.ys[Math.max(0, Math.min(s.ys.length - 1, Math.round(x / 8)))];
  return r;
}
