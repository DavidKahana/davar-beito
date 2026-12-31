const CACHE_NAME = 'davar-beito-shell-v102';
const APP_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/styles/tokens.css',
  './assets/styles/main.css',
  './assets/styles/admin.css',
  './assets/js/hebrew.js',
  './assets/js/state.js',
  './assets/js/audio-player.js',
  './assets/js/scholars.js',
  './assets/js/share-card.js',
  './assets/js/admin.js',
  './assets/js/main.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
  );
  self.clients.claim();
});

// Network-first strategy: always serve latest updates when online, fall back to cache when offline
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/admin') || url.pathname.startsWith('/audio/')) return;

  event.respondWith(
    fetch(request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(() => caches.match(request).then(cached => cached || (request.mode === 'navigate' ? caches.match('./index.html') : undefined)))
  );
});
