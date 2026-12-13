/* Service worker for "اتكلم ألمانى مع هير وائل" — cache-first app shell. */
var CACHE_NAME = 'daw-v1';

var SHELL = [
  './',
  './index.html',
  './styles.css',
  './audio-generation-list.json',
  './js/app.js',
  './js/data.js',
  './js/audio.js',
  './js/lipsync.js',
  './js/conversation.js',
  './manifest.webmanifest',
  './assets/herr-wael.webp',
  './assets/frau-asmaa.webp',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(SHELL); })
      .catch(function () { /* some files (e.g. parallel-built modules) may not exist yet; cache what we can */ })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  var url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return; // only same-origin
  event.respondWith(
    caches.match(event.request, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      return fetch(event.request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(event.request, copy); });
        }
        return response;
      }).catch(function () {
        // Offline fallback: serve the cached shell for navigation requests.
        if (event.request.mode === 'navigate') return caches.match('./index.html');
        return undefined;
      });
    })
  );
});
