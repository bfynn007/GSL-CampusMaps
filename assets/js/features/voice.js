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
      .replace(/(\d+(?:\.\d+)?)\s?km\b/gi, '$1 kilometres')
      .replace(/(\d+(?:\.\d+)?)\s?m(?![a-z])/gi, '$1 metres')
      .replace(/(\d+)\s?mins?\b/gi, '$1 minutes')
      .replace(/\b1 (metre|minute|kilometre)s\b/g, '1 $1')
      .replace(/&/g, ' and ')
      .replace(/[·•|]/g, ', ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * How natural a voice sounds, best first. Devices ship several: the newer
   * "Natural"/"Neural"/"Online" and Google voices sound human, while the old
   * "Desktop" and eSpeak ones sound robotic. Voices that need the internet are
   * skipped when the phone is offline, since they would stay silent.
   */
  function voiceScore(v) {
    var name = v.name || '', l = (v.lang || '').toLowerCase().replace('_', '-');
    if (!/^en/.test(l)) return -1;
    if (navigator.onLine === false && v.localService === false) return -1;
    var s = 0;
    if (/natural|neural/i.test(name)) s += 100;
    if (/online/i.test(name)) s += 40;
    if (/google/i.test(name)) s += 60;
    if (/enhanced|premium|siri/i.test(name)) s += 50;
    if (/samantha|daniel|karen|moira|serena|libby|sonia|ryan|aria|jenny|guy|abeo|ezinne/i.test(name)) s += 25;
    if (/desktop|espeak|compact|zira|david|mark/i.test(name)) s -= 40;
    if (l === 'en-gh' || l === 'en-ng') s += 30;
    else if (l === 'en-gb') s += 20;
    else if (l === 'en-us') s += 12;
    else s += 6;
    return s;
  }

  var voiceChoice = null;
  function pickVoice() {
    if (voiceChoice || !canSpeak) return voiceChoice;
    var best = null, bestScore = -1;
    (synth.getVoices() || []).forEach(function (v) {
      var s = voiceScore(v);
      if (s > bestScore) { best = v; bestScore = s; }
    });
    voiceChoice = best;
    return voiceChoice;
  }
  if (canSpeak && synth.addEventListener) {
    synth.addEventListener('voiceschanged', function () { voiceChoice = null; pickVoice(); });
  }
  window.addEventListener('online', function () { voiceChoice = null; });
  window.addEventListener('offline', function () { voiceChoice = null; });

  /** Sentences, so long answers aren't cut off (some browsers stop after ~15 s). */
  function sentences(text) {
    return (text.match(/[^.!?]+[.!?]*/g) || [text]).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function say(text, opts) {
    if (!canSpeak || !text) return;
    if (opts && opts.interrupt) synth.cancel();
    var v = pickVoice();
    sentences(forSpeech(text)).forEach(function (part) {
      var u = new SpeechSynthesisUtterance(part);
      u.lang = v ? v.lang : lang();
      try { if (v) u.voice = v; } catch (e) { /* voice went away: the default still speaks */ }
      u.rate = 0.95;            // a touch slower than default sounds calmer and clearer
      u.pitch = 1;
      synth.speak(u);
    });
  }

  function quiet() { if (canSpeak) synth.cancel(); }

  /**
   * A new choice takes over at once (user, 2026-12-14): tapping a suggestion,
   * a pin, Directions, a place in the list, From, No stairs... stops what is
   * still being read, so the reply to that choice is heard straight away
   * instead of waiting behind the rest of the old one. Runs before the tap's
   * own handler (capture), so the new reply is never cut off itself.
   * Not a choice: opening Steps, scrolling, or shrinking the assistant
   * (marked data-voice-keep), which leave the reading going.
   */
  var CHOICE = 'button, a[href], select, input, label, [role="button"], [role="option"], .pin, [data-id]';
  if (canSpeak) {
    document.addEventListener('click', function (event) {
      if (!synth.speaking && !synth.pending) return;
      var el = event.target && event.target.closest ? event.target.closest(CHOICE) : null;
      if (!el || el.closest('[data-voice-keep], summary')) return;
      synth.cancel();
    }, true);
  }

  /** Listen for one question. Returns a function that stops listening. */
  function listen(o) {
    if (!canListen) { o.onError && o.onError('unsupported'); return function () {}; }
    if (navigator.onLine === false) { o.onError && o.onError('offline'); return function () {}; }
    quiet();                                   // don't let the phone hear itself
    var rec = new Recognition();
    rec.lang = lang();
    rec.interimResults = true;
    rec.continuous = true;      // don't stop at the first short pause ("I want to visit the ...")
    rec.maxAlternatives = 1;
    var finalText = '', failed = false, quietTimer = null;
    var hardStop = setTimeout(function () { stop(); }, 15000);
    function stop() { try { rec.stop(); } catch (e) { /* already stopped */ } }
    function stopAfterQuiet(ms) { clearTimeout(quietTimer); quietTimer = setTimeout(stop, ms); }
    rec.onresult = function (event) {
      var interim = '';
      finalText = '';
      for (var i = 0; i < event.results.length; i++) {
        var part = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += part + ' '; else interim += part;
      }
      o.onInterim && o.onInterim((finalText + interim).trim());
      // Finish once the speaker has paused: a little longer if mid-sentence.
      stopAfterQuiet(interim ? 2200 : 1400);
    };
    rec.onerror = function (event) {
      failed = true;
      if (event.error === 'aborted') return;
      o.onError && o.onError(event.error || 'error');
    };
    var lastInterim = '';
    var reportInterim = o.onInterim;
    o.onInterim = function (t) { lastInterim = t; reportInterim && reportInterim(t); };
    rec.onend = function () {
      clearTimeout(quietTimer); clearTimeout(hardStop);
      o.onEnd && o.onEnd();
      // Stopped by us mid-phrase: use what was heard so far.
      var text = (finalText.trim() || lastInterim).trim();
      if (!failed && text) o.onFinal && o.onFinal(text);
      else if (!failed) o.onError && o.onError('no-speech');
    };
    try { rec.start(); } catch (e) { clearTimeout(hardStop); o.onError && o.onError('error'); return function () {}; }
    return stop;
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
    say: say, quiet: quiet, listen: listen, pref: pref, _forSpeech: forSpeech, _score: voiceScore
  };
}(window.GSL));
