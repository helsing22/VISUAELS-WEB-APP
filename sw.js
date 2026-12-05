/* Service worker: cachea el shell de la app y el indice estatico (runtime).
   El contenido del sitio nunca pasa por aqui: las descargas son enlaces directos. */

const CACHE = 'vxwa-v3';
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
  './assets/js/parser.js',
  './assets/js/data.js',
  './assets/js/app.js',
  './assets/data/meta.json',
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
  if (url.origin !== location.origin) return;   // enlaces directos al sitio: no tocar

  // stale-while-revalidate para todo lo local (shell + partes del indice)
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
