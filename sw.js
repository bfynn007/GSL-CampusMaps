/**
 * sw.js — makes the Makola map work with no signal.
 *
 * Every file the page uses is local, so once these files are cached the whole
 * map, search and directions work offline.
 *
 * Online requests use the network. Offline requests can use the Makola
 * release snapshot installed below. Other pages keep their own URLs and
 * normal browser behaviour.
 *
 * RELEASING: change VERSION whenever any file listed below changes.
 */
'use strict';

var CACHE_PREFIX = 'gsl-map-v';
var VERSION = CACHE_PREFIX + '48';
var VOICE_CACHE_PREFIX = 'gsl-campus-voice-';
var VOICE_CACHE = VOICE_CACHE_PREFIX + 'pico-v1';
var VOICE_PATH = new URL('./assets/voice/pico-v1/', self.registration.scope).href;

var PRECACHE = [
  './makola-campus-map.html',
  './manifest.webmanifest',
  './assets/css/base.css',
  './assets/css/map.css',
  './assets/css/map-makola.css',
  './assets/css/directions.css',
  './assets/css/chat.css',
  './assets/js/core/icons.js',
  './assets/js/core/map-core.js',
  './assets/data/makola/geo.js',
  './assets/js/features/search.js',
  './assets/js/features/route.js',
  './assets/js/core/offline.js',
  './assets/js/features/voice.js',
  './assets/js/features/chat.js',
  './assets/js/pages/makola-map.js',
  './assets/data/makola/places.js',
  './assets/data/makola/routes.js',
  './assets/vendor/ngraph.graph.min.js',
  './assets/vendor/ngraph.path.min.js',
  './assets/img/makola/makola-campus-plan-updated-v4.png',
  './assets/img/icons/icon-192.png',
  './assets/img/icons/icon-512.png',
  './assets/img/icons/apple-touch-icon.png'
];
var PRECACHE_URLS = PRECACHE.map(function (path) { return new URL(path, self.registration.scope).href; });

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(VERSION)
      .then(function (cache) {
        return cache.addAll(PRECACHE_URLS.map(function (url) { return new Request(url, { cache: 'reload' }); }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (key) {
          return (key.indexOf(CACHE_PREFIX) === 0 && key !== VERSION) ||
            (key.indexOf(VOICE_CACHE_PREFIX) === 0 && key !== VOICE_CACHE);
        })
          .map(function (key) { return caches.delete(key); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  if (request.mode === 'navigate') url.search = '';
  if (url.href.indexOf(VOICE_PATH) === 0) {
    event.respondWith(caches.open(VOICE_CACHE).then(function (cache) {
      return cache.match(request).then(function (hit) {
        return hit || fetch(request).then(function (response) {
          if (!response.ok) return response;
          return cache.put(request, response.clone()).catch(function () { /* storage may be full */ })
            .then(function () { return response; });
        });
      });
    }).catch(function () { return fetch(request); }));
    return;
  }
  if (PRECACHE_URLS.indexOf(url.href) === -1) return;

  event.respondWith(
    fetch(request, { cache: 'no-cache' }).catch(function () {
      return caches.open(VERSION)
        .then(function (cache) { return cache.match(url.href); })
        .then(function (hit) { return hit || Response.error(); });
    })
  );
});
