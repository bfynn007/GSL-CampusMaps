/**
 * voice.js — speaking and listening, using only what the browser provides.
 *
 * There is no AI model here. Speaking uses the phone's own text-to-speech
 * (works offline). Listening uses the browser's speech recognition; in Chrome
 * that sends the audio to the browser maker's speech service and needs a
 * connection, so the assistant says so and typing always works.
 *
 *   GSL.voice.canSpeak / canListen
 *   GSL.voice.say(text, { interrupt })    read text aloud
 *   GSL.voice.quiet()                     stop talking
 *   GSL.voice.listen({ onInterim, onFinal, onEnd, onError }) -> stop()
 *   GSL.voice.pref(name[, on])            remembered on/off switches
 */
(function (GSL) {
  'use strict';

  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synth = window.speechSynthesis;
  var canSpeak = !!(synth && window.SpeechSynthesisUtterance);
  var canListen = !!Recognition;

  function lang() {
    var l = navigator.language || '';
    return /^en/i.test(l) ? l : 'en-GB';
  }

  /** Text as it should sound: units in words, no symbols read out. */
  function forSpeech(text) {
    return String(text)
      .replace(/(\d+)\s?m\b/g, '$1 metres')
      .replace(/(\d+)\s?min\b/g, '$1 minutes')
      .replace(/\b1 (metre|minute)s\b/g, '1 $1')
      .replace(/&/g, ' and ')
      .replace(/[·•|]/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  var voiceChoice = null;
  function pickVoice() {
    if (voiceChoice || !canSpeak) return voiceChoice;
    var voices = synth.getVoices() || [];
    var want = lang().toLowerCase();
    voiceChoice = voices.filter(function (v) { return v.lang && v.lang.toLowerCase() === want; })[0] ||
      voices.filter(function (v) { return /^en/i.test(v.lang || ''); })[0] || null;
    return voiceChoice;
  }
  if (canSpeak && 'onvoiceschanged' in synth) {
    synth.addEventListener('voiceschanged', function () { voiceChoice = null; pickVoice(); });
  }

  function say(text, opts) {
    if (!canSpeak || !text) return;
    if (opts && opts.interrupt) synth.cancel();
    var u = new SpeechSynthesisUtterance(forSpeech(text));
    u.lang = lang();
    var v = pickVoice();
    if (v) u.voice = v;
    synth.speak(u);
  }

  function quiet() { if (canSpeak) synth.cancel(); }

  /** Listen for one question. Returns a function that stops listening. */
  function listen(o) {
    if (!canListen) { o.onError && o.onError('unsupported'); return function () {}; }
    if (navigator.onLine === false) { o.onError && o.onError('offline'); return function () {}; }
    quiet();                                   // don't let the phone hear itself
    var rec = new Recognition();
    rec.lang = lang();
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    var finalText = '', failed = false;
    rec.onresult = function (event) {
      var interim = '';
      for (var i = event.resultIndex; i < event.results.length; i++) {
        var part = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += part; else interim += part;
      }
      o.onInterim && o.onInterim((finalText + interim).trim());
    };
    rec.onerror = function (event) {
      failed = true;
      if (event.error === 'aborted') return;
      o.onError && o.onError(event.error || 'error');
    };
    rec.onend = function () {
      o.onEnd && o.onEnd();
      if (!failed && finalText.trim()) o.onFinal && o.onFinal(finalText.trim());
      else if (!failed) o.onError && o.onError('no-speech');
    };
    try { rec.start(); } catch (e) { o.onError && o.onError('error'); return function () {}; }
    return function () { try { rec.stop(); } catch (e) { /* already stopped */ } };
  }

  /** A remembered on/off switch (per phone; works without storage too). */
  var memory = {};
  function pref(name, on) {
    var key = 'gsl-voice-' + name;
    if (arguments.length > 1) {
      memory[key] = !!on;
      try { localStorage.setItem(key, on ? '1' : '0'); } catch (e) { /* private mode */ }
      return !!on;
    }
    if (key in memory) return memory[key];
    try { return localStorage.getItem(key) === '1'; } catch (e) { return false; }
  }

  GSL.voice = {
    canSpeak: canSpeak, canListen: canListen,
    say: say, quiet: quiet, listen: listen, pref: pref, _forSpeech: forSpeech
  };
}(window.GSL));
