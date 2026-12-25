'use strict';

const PREFIX = 'islandguessr-' + self.registration.scope;
const CACHE = PREFIX + 'v9';
const FILES = [
  './',
  './index.html',
  './styles.css',
  './engine.js',
  './map.js',
  './app.js',
  './data/islands.js',
  './data/coasts.js',
  './data/README.md',
  './fonts/1.ttf',
  './fonts/2.ttf',
  './fonts/3.ttf',
  './fonts/Muraka.ttf',
  './icon.svg',
  './manifest.webmanifest'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith(PREFIX) && key !== CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  if (new URL(event.request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(event.request).then(hit => {
      if (hit) return hit;
      return fetch(event.request).catch(() => (
        event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()
      ));
    })
  );
});
