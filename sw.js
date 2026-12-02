/* Service worker: cachea el shell de la app (no el contenido del sitio) */

const CACHE = 'vxwa-shell-v1';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/img/favicon.svg',
  './assets/css/style.css',
  './assets/js/config.js',
  './assets/js/icons.js',
  './assets/js/store.js',
  './assets/js/db.js',
  './assets/js/fetcher.js',
  './assets/js/parser.js',
  './assets/js/app.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(SHELL.map((u) => c.add(u)))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;      // nunca tocar contenido externo
  if (url.pathname.startsWith('/vx/')) return;      // ni el proxy local

  // stale-while-revalidate para el shell
  e.respondWith(
    caches.match(req).then((cached) => {
      const net = fetch(req).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(req, res.clone()));
        return res;
      }).catch(() => cached);
      return cached || net;
    })
  );
});
