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
 *   GSL.voice.listen({ onStart, onInterim, onFinal, onEnd, onError }) -> { stop, cancel }
 *   GSL.voice.pref(name[, on])            remembered on/off switches
 */
(function (GSL) {
  'use strict';

  var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  var synth = window.speechSynthesis;
  var canSpeak = !!(synth && window.SpeechSynthesisUtterance);
  var canListen = !!Recognition;
  var SPEECH_LANGUAGE = 'en-GB';

  function recognitionLanguage() {
    var l = navigator.language || '';
    return /^en/i.test(l) ? l : SPEECH_LANGUAGE;
  }

  function locale(v) { return (v.lang || '').toLowerCase().replace(/_/g, '-'); }
  function isBritish(v) { return /^en-(?:[a-z]{4}-)?gb(?:-|$)/.test(locale(v)); }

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
    var name = v.name || '', l = locale(v);
    if (!/^en(?:-|$)/.test(l) || /^en-(?:[a-z]{4}-)?ng(?:-|$)/.test(l)) return -1;
    if (navigator.onLine === false && v.localService === false) return -1;
    var s = 0;
    if (/natural|neural/i.test(name)) s += 100;
    if (/online/i.test(name)) s += 40;
    if (/google/i.test(name)) s += 60;
    if (/enhanced|premium|siri/i.test(name)) s += 50;
    if (/samantha|daniel|karen|moira|serena|libby|sonia|ryan|aria|jenny|guy|abeo|ezinne/i.test(name)) s += 25;
    if (/desktop|espeak|compact|zira|david|mark/i.test(name)) s -= 40;
    if (l === 'en-us') s += 12;
    return s;
  }

  var voiceKey = 'gsl-voice-en-GB';
  var preferredVoice = '';
  var previousVoice = '';
  var pendingSpeech = [];
  var voiceTimer = null;
  var voiceListWaited = false;
  try {
    preferredVoice = localStorage.getItem(voiceKey) || '';
    previousVoice = localStorage.getItem('gsl-voice-default') || '';
  } catch (e) { /* storage unavailable */ }

  function voiceId(v) { return v.voiceURI || v.name + ':' + v.lang; }

  function rememberBritishVoice(v) {
    if (!preferredVoice && v && isBritish(v)) {
      preferredVoice = voiceId(v);
      try { localStorage.setItem(voiceKey, preferredVoice); } catch (e) { /* keep it for this page */ }
    }
    return v;
  }

  function pickVoice(allowFallback) {
    var voices = (synth.getVoices() || []).filter(function (v) { return voiceScore(v) >= 0; });
    var british = voices.filter(isBritish);
    // Use the same named UK voice across devices that offer it.
    var recommended = british.filter(function (v) {
      var name = v.name + ' ' + voiceId(v);
      return /\ben-GB-SoniaNeural\b/i.test(name) || /\bmicrosoft\b.*\bsonia\b.*\bnatural\b/i.test(name);
    });
    var saved = preferredVoice || previousVoice;
    var savedCandidates = !preferredVoice && recommended.length ? recommended : british;
    var match = savedCandidates.filter(function (v) { return voiceId(v) === saved; })[0];
    if (match) return rememberBritishVoice(match);
    if (!allowFallback && (!british.length || (preferredVoice && navigator.onLine !== false))) return null;

    var candidates = recommended.length ? recommended : (british.length ? british : voices);
    var best = null, bestScore = -1;
    candidates.forEach(function (v) {
      var s = voiceScore(v);
      if (s > bestScore || (s === bestScore && best && voiceId(v) < voiceId(best))) { best = v; bestScore = s; }
    });
    return rememberBritishVoice(best);
  }

  function flushSpeech(allowFallback) {
    if (!pendingSpeech.length) return;
    allowFallback = allowFallback || voiceListWaited;
    var v = pickVoice(allowFallback);
    if (!v && !allowFallback) return;
    clearTimeout(voiceTimer);
    voiceTimer = null;
    var parts = pendingSpeech;
    pendingSpeech = [];
    parts.forEach(function (part) {
      var u = new SpeechSynthesisUtterance(part);
      u.lang = v ? v.lang.replace(/_/g, '-') : SPEECH_LANGUAGE;
      try { if (v) u.voice = v; } catch (e) { /* voice went away */ }
      u.rate = 0.95;
      u.pitch = 1;
      synth.speak(u);
    });
  }
  if (canSpeak && synth.addEventListener) {
    synth.addEventListener('voiceschanged', function () { flushSpeech(false); });
  }

  /** Sentences, so long answers aren't cut off (some browsers stop after ~15 s). */
  function sentences(text) {
    return (text.match(/[^.!?]+[.!?]*/g) || [text]).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function say(text, opts) {
    if (!canSpeak || !text) return;
    if (opts && opts.interrupt) quiet();
    pendingSpeech = pendingSpeech.concat(sentences(forSpeech(text)));
    flushSpeech(false);
    // Some phones populate their list asynchronously after the page loads.
    if (pendingSpeech.length && voiceTimer === null) {
      voiceTimer = setTimeout(function () { voiceListWaited = true; flushSpeech(true); }, 700);
    }
  }

  function quiet() {
    clearTimeout(voiceTimer);
    voiceTimer = null;
    pendingSpeech = [];
    if (canSpeak) synth.cancel();
  }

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
      if (!synth.speaking && !synth.pending && !pendingSpeech.length) return;
      var el = event.target && event.target.closest ? event.target.closest(CHOICE) : null;
      if (!el || el.closest('[data-voice-keep], summary')) return;
      quiet();
    }, true);
  }

  /** Request the microphone from the tap and listen for one question. */
  function listen(o) {
    if (!canListen) { o.onError('unsupported'); return null; }
    if (navigator.onLine === false) { o.onError('offline'); return null; }
    quiet();                                   // don't let the phone hear itself
    var rec = new Recognition();
    rec.lang = recognitionLanguage();
    rec.interimResults = true;
    rec.continuous = true;      // don't stop at the first short pause ("I want to visit the ...")
    rec.maxAlternatives = 1;
    var finalText = '', lastInterim = '', quietTimer, hardStop;
    var active = true, started = false, microphoneGranted = false;

    function finish() {
      active = false;
      clearTimeout(quietTimer);
      clearTimeout(hardStop);
      o.onEnd();
    }

    function fail(code) {
      if (!active) return;
      finish();
      if (code !== 'aborted') o.onError(code);
    }

    function cancel() {
      if (!active) return;
      finish();
      if (started) {
        try { rec.abort(); } catch (e) { /* recognition already ended */ }
      }
    }

    function stop() {
      if (!active) return;
      if (!started) { cancel(); return; }
      try { rec.stop(); } catch (e) { fail('error'); }
    }

    function start() {
      if (!active) return;
      try {
        rec.start();
        started = true;
        hardStop = setTimeout(stop, 15000);
      } catch (e) {
        fail(e.name === 'NotAllowedError' ? (microphoneGranted ? 'service-not-allowed' : 'not-allowed') : 'error');
      }
    }

    rec.onstart = function () { if (active) o.onStart(); };
    function stopAfterQuiet(ms) { clearTimeout(quietTimer); quietTimer = setTimeout(stop, ms); }
    rec.onresult = function (event) {
      if (!active) return;
      var interim = '';
      finalText = '';
      for (var i = 0; i < event.results.length; i++) {
        var part = event.results[i][0].transcript;
        if (event.results[i].isFinal) finalText += part + ' '; else interim += part;
      }
      lastInterim = (finalText + interim).trim();
      o.onInterim(lastInterim);
      // Finish once the speaker has paused: a little longer if mid-sentence.
      stopAfterQuiet(interim ? 2200 : 1400);
    };
    rec.onerror = function (event) {
      fail(event.error === 'not-allowed' && microphoneGranted ? 'service-not-allowed' : event.error || 'error');
    };
    rec.onend = function () {
      if (!active) return;
      finish();
      var text = (finalText.trim() || lastInterim).trim();
      if (text) o.onFinal(text);
      else o.onError('no-speech');
    };

    var media = navigator.mediaDevices;
    if (media && media.getUserMedia) {
      media.getUserMedia({ audio: true }).then(function (stream) {
        // Recognition opens its own stream. Release the permission-check stream first.
        stream.getTracks().forEach(function (track) { track.stop(); });
        microphoneGranted = true;
        start();
      }, function (error) {
        fail(error.name === 'NotFoundError' ? 'audio-capture' :
          error.name === 'NotAllowedError' || error.name === 'SecurityError' ? 'not-allowed' : 'microphone-unavailable');
      });
    } else {
      start();
    }
    return active ? { stop: stop, cancel: cancel } : null;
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
