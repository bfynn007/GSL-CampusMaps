/**
 * offline.js — registers the service worker and nudges students to install the map.
 *
 * Why the nudge matters on iPhone: Safari clears a site's saved files after
 * seven days without a visit, but not for a page added to the Home Screen.
 * Chrome and Edge offer a real install button instead.
 *
 * Needs <p id="installHint" hidden> on the page. Does nothing if the browser
 * has no service worker or the page is not on https (localhost is fine).
 */
(function () {
  'use strict';

  var KEY = 'gsl-install-hint-dismissed';
  var hint = document.getElementById('installHint');

  function read() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function write() { try { localStorage.setItem(KEY, '1'); } catch (e) { /* private mode: fine */ } }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(function () { /* the map still works online */ });
  }

  if (!hint || read()) return;

  var standalone = window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
  if (standalone) return;                     // already installed

  var onIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var deferred = null;

  function show(html) {
    hint.innerHTML = html + '<button type="button" class="hint-x" data-act="dismiss">Not now</button>';
    hint.hidden = false;
  }

  hint.addEventListener('click', function (event) {
    var act = event.target.closest('[data-act]');
    if (!act) return;
    if (act.dataset.act === 'install' && deferred) {
      deferred.prompt();
      deferred = null;
    }
    write();
    hint.hidden = true;
  });

  if (onIos) {
    show('<span>Keep this map on your phone, working without signal: tap <b>Share</b>, then <b>Add to Home Screen</b>.</span>');
  }

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    deferred = event;
    show('<span>Install this map on your phone to use it without signal.</span>' +
      '<button type="button" class="hint-go" data-act="install">Install</button>');
  });
}());
