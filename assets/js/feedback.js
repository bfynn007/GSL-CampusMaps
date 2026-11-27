/**
 * feedback.js — records questions the map could not answer, so place
 * descriptions and the `ask` table can be improved.
 *
 *   GSL.feedback.miss('where is the moot court', 'chat');
 *
 * What is sent: the campus, where it came from (search or chat) and the
 * question, trimmed to 80 characters. Long numbers and email addresses are
 * blanked first. No location, no device details, no cookies. The server
 * (nginx/default.conf) writes these lines without the sender's IP address.
 *
 * Each question is sent once per visit, and nothing is sent while offline.
 */
(function (GSL) {
  'use strict';

  var sent = {};
  var campus = (document.body.className.match(/campus-([a-z]+)/) || [])[1] || 'unknown';

  /** Remove anything that could identify someone before it leaves the phone. */
  function scrub(text) {
    return String(text || '')
      .replace(/[^\s@]+@[^\s@]+/g, '[email]')
      .replace(/\+?\d[\d\s-]{4,}\d/g, '[number]')
      .replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function miss(text, source) {
    var q = scrub(text);
    var key = q.toLowerCase();
    if (q.length < 3 || sent[key] || navigator.onLine === false) return;
    sent[key] = true;
    try {
      fetch('_miss?c=' + encodeURIComponent(campus) + '&s=' + encodeURIComponent(source || 'search') +
        '&q=' + encodeURIComponent(q), { method: 'GET', keepalive: true, cache: 'no-store', credentials: 'omit' })
        .catch(function () { /* a lost report is fine */ });
    } catch (e) { /* very old browser: skip */ }
  }

  GSL.feedback = { miss: miss, _scrub: scrub };
}(window.GSL));
