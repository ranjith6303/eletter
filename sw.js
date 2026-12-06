/* e-Letter – offline support (service worker)
   Strategy
   - index.html and the other files are saved on the phone when the app is first opened online.
   - Afterwards the app opens with NO internet. When the phone is online, the newest index.html
     is fetched first (and saved again); if the network is slow (4 s) or absent, the saved copy is used.
   - The page's own update logic talks to this worker: message "info" -> reply {notice}, message "skip" -> activate.
   To roll out a NEW sw.js (optional): change VERSION below. Put a short text in NOTICE if you want the
   app to show "പുതിയ പതിപ്പ് ലഭ്യമാണ്: …  [പുതുക്കുക]"; leave NOTICE empty for a silent update. */
const VERSION = '1.0.1';
const NOTICE = '';
const CACHE = 'eletter-' + VERSION;
const INDEX = new URL('index.html', self.registration.scope).href;
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(async cache => {
      await cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
      const idx = await cache.match('index.html');
      if (idx) await cache.put(INDEX, idx.clone());
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('eletter-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data === 'skip') {
    self.skipWaiting();
  } else if (event.data === 'info') {
    if (event.ports && event.ports[0]) event.ports[0].postMessage({ version: VERSION, notice: NOTICE });
  }
});

async function networkFirstPage(request) {
  const cache = await caches.open(CACHE);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(INDEX, { signal: ctrl.signal, cache: 'no-cache' });
    clearTimeout(timer);
    if (res && res.ok) {
      await cache.put(INDEX, res.clone());
      return res;
    }
    throw new Error('bad response');
  } catch (e) {
    const hit = await cache.match(INDEX);
    if (hit) return hit;
    throw e;
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok && new URL(request.url).origin === self.location.origin) cache.put(request, res.clone());
  return res;
}

function isAppPage(url) {
  const base = new URL(self.registration.scope).pathname;
  return url.pathname === base || url.pathname === base + 'index.html';
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;   // never touch other websites
  if (url.searchParams.has('nosw')) return;          // used by install.html to test the real server
  if (req.mode === 'navigate') {
    if (isAppPage(url)) event.respondWith(networkFirstPage(req));
    return;                                          // other pages (e.g. install.html) go straight to the network
  }
  event.respondWith(cacheFirst(req).catch(() => caches.match(req, { ignoreSearch: true })));
});
