/* ============================================================
   RuangDompet — service worker (app shell offline)
   Strategi: precache shell, lalu stale-while-revalidate.
   ============================================================ */
'use strict';

const CACHE_VERSION = 'ruangdompet-v4';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './src/core.js',
  './src/model.js',
  './src/csv.js',
  './src/xlsx.js',
  './src/store.js',
  './src/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Font Google: cache-first agar tetap tersedia offline setelah kunjungan pertama.
  if (!sameOrigin) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => undefined);
        return response;
      }).catch(() => cached))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => undefined);
        }
        return response;
      }).catch(() => cached || caches.match('./index.html'));

      return cached || network;
    })
  );
});
