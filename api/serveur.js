// Le serveur de l'API, sur Node et sans dépendance : `npm run api`. Les réglages sont dans api/README.md.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { createWorkshop } from './atelier.js';
import { createApi } from './routes.js';
import { decode, hasFfmpeg } from './son.js';

export function start({ port = 8787, host, ffmpeg = hasFfmpeg(), ...options } = {}) {
  const workshop = createWorkshop();
  const api = createApi({
    docs: readFileSync(new URL('./openapi.json', import.meta.url), 'utf8'), analyze: workshop.analyze,
    decode: (bytes, most) => decode(bytes, most, { ffmpeg }), formats: ffmpeg ? ['wav', 'mp3', 'm4a', 'ogg', 'webm', 'flac'] : ['wav'], ...options,
  });
  const server = createServer(async (req, res) => {
    try {
      const body = req.method === 'POST' ? Readable.toWeb(req) : undefined;
      const response = await api(new Request(new URL(req.url, 'http://api'), { method: req.method, headers: req.headers, body, duplex: 'half' }));
      const data = Buffer.from(await response.arrayBuffer());
      // Refusé avant d'avoir tout reçu : on raccroche plutôt que de lire la suite pour rien.
      if (!req.complete && req.method === 'POST') res.setHeader('connection', 'close');
      res.writeHead(response.status, { ...Object.fromEntries(response.headers), 'content-length': data.length }).end(data);
    } catch { res.writeHead(400, { connection: 'close' }).end(); }      // adresse ou méthode que le web n'admet pas
  });
  server.requestTimeout = 120000;                            // un envoi trop lent ne garde pas la place des autres
  server.on('close', workshop.close);
  return new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => resolve(server)); });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PORT, ORIGINS, MAX_MB, MAX_MINUTES } = process.env;
  const server = await start({
    port: Number(PORT) || 8787, origins: ORIGINS ? ORIGINS.split(',').map(o => o.trim()) : null,
    ...MAX_MB && { maxBytes: MAX_MB * 1e6 }, ...MAX_MINUTES && { maxSeconds: MAX_MINUTES * 60 },
  });
  console.log(`API de Melodia : http://localhost:${server.address().port}`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { server.close(); server.closeIdleConnections(); });
}
