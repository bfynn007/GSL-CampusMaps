/**
 * offline.js — registers the service worker (sw.js), so the map, its data and
 * the plan keep working with no signal after the first visit.
 *
 * Does nothing if the browser has no service worker or the page is not on
 * https (localhost is fine).
 */
(function () {
  'use strict';

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* the map still works online */ });
  }
}());
