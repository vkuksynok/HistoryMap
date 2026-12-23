/* service worker — offline cache for the History Atlas */
const SHELL = 'histmap-shell-v42';
const TILES = 'histmap-tiles-v1';
const LANGS = 'histmap-langs-v1';      // translations this device has used; survives app updates
const isLang = (path) => /\/js\/data_[a-z]{2}\.js$/.test(path);
const shellFiles = [
  './', './index.html', './css/style.css',
  './js/i18n.js', './js/projection.js', './js/data.js',
  './js/map.js', './js/boot.js', './js/timeline.js',
  './js/app.js', './js/mobile.js', './js/territories.js', './js/cities.js', './js/tours.js',
  './js/overlay.js', './js/related.js', './js/editor.js',
  './manifest.webmanifest', './icon192.png', './icon512.png'
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(SHELL).then(c => c.addAll(shellFiles)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== SHELL && k !== TILES && k !== LANGS).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// The page names the translation it is using. On a first visit that file was
// loaded before this worker took over, so it is not in any cache yet.
self.addEventListener('message', (ev) => {
  const url = new URL((ev.data && ev.data.keep) || '', self.registration.scope);
  if (url.origin !== location.origin || !isLang(url.pathname)) return;
  ev.waitUntil(caches.open(LANGS).then(async (c) => {
    if (!(await c.match(url.href))) await c.add(url.href);
  }).catch(() => {}));
});

self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/history/')) return;   // the text pages for search engines are not part of the app
  if (url.pathname.includes('/tiles/')) {
    // cache-first for tiles
    ev.respondWith(
      caches.open(TILES).then(async (cache) => {
        const hit = await cache.match(ev.request);
        if (hit) return hit;
        const resp = await fetch(ev.request);
        if (resp.ok) cache.put(ev.request, resp.clone());
        return resp;
      })
    );
  } else if (ev.request.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname)) {
    // the page itself: the app keeps its view in the address (?y=…&lat=…), so
    // every such address is the same page — one cached copy answers them all
    ev.respondWith(
      fetch(ev.request).then(r => {
        if (r.ok) { const clone = r.clone(); caches.open(SHELL).then(c => c.put('./', clone)); }
        return r;
      }).catch(() => caches.match('./'))
    );
  } else {
    // network-first for app files (updates apply instantly; offline falls back)
    ev.respondWith(
      fetch(ev.request).then(r => {
        if (r.ok && ev.request.method === 'GET') {
          const clone = r.clone();
          caches.open(isLang(url.pathname) ? LANGS : SHELL).then(c => c.put(ev.request, clone));
        }
        return r;
      }).catch(() => caches.match(ev.request))
    );
  }
});
