// D'une photo de partition imprimée à ses notes et à leurs durées. L'image ne quitte pas l'appareil.
const BIGGEST = 2600;                                          // pixels : au-delà, la lecture est plus lente sans être meilleure

/** Lit un fichier image. Rend une promesse de {image, staves, sharps, meter}, décrits dans `omr.js`. Une portée donne `y(x)`, sa ligne du bas. */
export async function readSheetPhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, BIGGEST / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const px = g.getImageData(0, 0, c.width, c.height).data, data = new Uint8Array(c.width * c.height);
  for (let i = 0; i < data.length; i++) data[i] = px[i * 4] * .3 + px[i * 4 + 1] * .59 + px[i * 4 + 2] * .11;
  // Un worker doit venir du site qui l'ouvre : ce petit module local permet de lire une partition depuis un autre site.
  const url = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL('./omr-worker.js', import.meta.url).href)};`], { type: 'text/javascript' }));
  const worker = new Worker(url, { type: 'module' });
  try {
    const r = await new Promise((resolve, reject) => {
      worker.onmessage = e => e.data.error ? reject(new Error(e.data.error)) : resolve(e.data);
      worker.onerror = () => reject(new Error("La lecture n'a pas pu démarrer"));
      worker.postMessage({ data, w: c.width, h: c.height }, [data.buffer]);
    });
    for (const s of r.staves) s.y = x => s.ys[Math.max(0, Math.min(s.ys.length - 1, Math.round(x / 8)))];
    return r;
  } finally { worker.terminate(); URL.revokeObjectURL(url); }
}
