// Service worker: makes the installed PWA open instantly and work offline
// (the offline valley needs nothing from the network). The build stamps
// CACHE with a content hash so each release replaces the old shell.
const CACHE = 'wh-__BUILD__';

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './styles.css', './manifest.webmanifest', './client/main.js']).catch(() => {})));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname === '/ws') return;
  // network first for same-origin code (fresh after deploys), cache as fallback
  if (url.origin === location.origin) {
    // named by build (?v=): the same name is always the same file, so what is
    // kept is right, and starting up needs no round trip for each script
    if (url.searchParams.has('v')) {
      e.respondWith(caches.open(CACHE).then((c) => c.match(req).then((r) => r || fetch(req).then((res) => {
        if (res.ok) c.put(req, res.clone());
        return res;
      }))).catch(() => caches.match(req, { ignoreSearch: true })).then((r) => r || Response.error()));
      return;
    }
    e.respondWith(
      // no-cache: always revalidate with the server (a cheap 304 when nothing
      // changed) instead of trusting the browser's ten-minute HTTP cache
      fetch(req, { cache: 'no-cache' }).then((res) => {
        const copy = res.clone();
        if (res.ok) caches.open(CACHE).then((c) => c.put(req, copy));
        return res;
      }).catch(() => caches.match(req).then((r) => r || caches.match('./index.html'))),
    );
    return;
  }
  // fonts: cache first. Anything else from another site (the play link, a
  // live valley's /api/info) goes straight to the network, never the cache.
  if (!/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return;
  e.respondWith(caches.match(req).then((r) => r || fetch(req).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
    return res;
  })));
});
