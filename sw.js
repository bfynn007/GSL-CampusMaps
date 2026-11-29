/**
 * sw.js — makes the Makola map work with no signal.
 *
 * GPS needs no network, and every file the page uses is local, so once these
 * files are cached the whole map, search and directions work offline.
 *
 * Code, styles and data are fetched from the network first (cache only when
 * offline), so a phone never mixes files from two releases. Images are cache-first.
 *
 * RELEASING: change VERSION whenever any file listed below changes. A new
 * VERSION re-downloads everything and removes the old copy. Pages themselves
 * are fetched fresh when online, so a missed bump only delays JS/CSS/data
 * updates until the next visit, it never breaks the page.
 */
'use strict';

var VERSION = 'gsl-map-v25';

var PRECACHE = [
  './makola-campus-map.html',
  './manifest.webmanifest',
  './assets/css/base.css',
  './assets/css/map.css',
  './assets/css/map-makola.css',
  './assets/css/locate.css',
  './assets/css/chat.css',
  './assets/js/icons.js',
  './assets/js/map-core.js',
  './assets/js/makola.geo.js',
  './assets/js/search.js',
  './assets/js/locate.js',
  './assets/js/route.js',
  './assets/js/offline.js',
  './assets/js/feedback.js',
  './assets/js/voice.js',
  './assets/js/chat.js',
  './assets/js/makola-map.js',
  './assets/data/makola.js',
  './assets/data/makola-routes.js',
  './assets/vendor/ngraph.graph.min.js',
  './assets/vendor/ngraph.path.min.js',
  './assets/img/makola/makola-campus-plan-updated-v4.png',
  './assets/img/icons/icon-192.png',
  './assets/img/icons/icon-512.png',
  './assets/img/icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(VERSION)
      .then(function (cache) { return cache.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) { return key !== VERSION; })
          .map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (url.origin !== self.location.origin) return;          // never touch other sites
  if (url.pathname.slice(-6) === '/_miss') return;         // reports go straight to the server, never cached

  // Pages: the network when there is one (so updates arrive), else the cache.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(function (response) {
        if (response.ok) {
          var copy = response.clone();
          caches.open(VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        return caches.match(request, { ignoreSearch: true })
          .then(function (hit) { return hit || caches.match('./makola-campus-map.html'); });
      })
    );
    return;
  }

  // Code, styles and data: the network first (checked with the server, never a
  // stale browser copy), the cache only when offline. Serving these from the
  // cache first could mix files from two releases (a new chat.js with an old
  // map-core.js), which once left the assistant blank.
  if (/\.(js|css|json)$/.test(url.pathname)) {
    event.respondWith(
      fetch(request, { cache: 'no-cache' }).then(function (response) {
        if (response.ok) {
          var copy = response.clone();
          caches.open(VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () {
        return caches.match(request).then(function (hit) { return hit || Response.error(); });
      })
    );
    return;
  }

  // Images and everything else: the cached copy straight away, refreshed in the background.
  event.respondWith(
    caches.match(request).then(function (hit) {
      var refresh = fetch(request).then(function (response) {
        if (response.ok) {
          var copy = response.clone();
          caches.open(VERSION).then(function (cache) { cache.put(request, copy); });
        }
        return response;
      }).catch(function () { return hit; });
      if (hit) { event.waitUntil(refresh.catch(function () {})); return hit; }
      return refresh;
    })
  );
});
