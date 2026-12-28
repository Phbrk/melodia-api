// Garde les fichiers pour marcher hors ligne, et redemande toujours s'ils ont changé :
// GitHub Pages laisse le navigateur les garder dix minutes, ce qui mélangerait une page neuve et un style ancien.
const CACHE = 'melodia';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(e.request, { cache: 'no-cache', signal: AbortSignal.timeout(6000) });
      if (res.ok) e.waitUntil(cache.put(e.request, res.clone()));
      return res;
    } catch {
      return await cache.match(e.request, { ignoreSearch: true }) || Response.error();
    }
  })());
});
