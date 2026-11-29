/*
 * Service worker: makes Tablet FPS installable and quick to open.
 *   the page (navigations)    network first, the cached copy when offline:
 *                             a new deploy is picked up on the next launch
 *   assets/* (hashed names)   cache first: they never change; old builds'
 *                             chunks stay cached, so a page from before a
 *                             deploy still finds them
 *   sfx, fx, models, icons    cache first, refreshed in the background
 */
const CACHE = 'tfps-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // PeerJS, ICE servers: never cached
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r ?? caches.match('./')))
    );
    return;
  }
  if (/\/(assets|sfx|fx|models|icons)\//.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then((hit) => {
        if (hit && /\/assets\//.test(url.pathname)) return hit; // hashed: never changes
        const net = fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        });
        if (!hit) return net;
        net.catch(() => {}); // refresh in the background
        return hit;
      })
    );
  }
});
