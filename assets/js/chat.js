/**
 * chat.js — the campus assistant: ask in your own words, get an answer built
 * only from the campus data.
 *
 * There is no AI model here. A question is sorted by a few plain patterns
 * (where is, directions, how far, nearest, where am I, hello, thanks, help),
 * the place is found with GSL.search, and the reply is filled into a fixed
 * sentence from that place's data. So it can never invent a room: if the data
 * doesn't have it, it says so (and the question is logged, without personal
 * details, through GSL.feedback).
 *
 *   GSL.chat.init({ finder, router, locator, show, launcher, panel });
 *     show(row)   puts a search row on the map (highlight + details card)
 */
(function (GSL) {
  'use strict';

  var esc = function (t) { return GSL.map.esc(t); };
  function the(name) { return /^the /i.test(name) ? name : 'the ' + name; }
  function cap(text) { return text.charAt(0).toUpperCase() + text.slice(1); }

  // ---- understanding the question --------------------------------------------

  var PATTERNS = {
    greet: /^(hi|hello|hey|hiya|good (morning|afternoon|evening)|yo)\b/,
    thanks: /\b(thanks?|thank you|thx|cheers)\b/,
    help: /^(help|what can you do|what do you do|how does this work)\b/,
    whereami: /\b(where am i|my location|where i am|am i on campus|which building am i)\b/,
    nearest: /\b(nearest|closest)\b/,
    howfar: /\b(how far|how long|distance)\b/,
    directions: /\b(directions?|take me|get to|go to|how do i get|how to get|route|way to|navigate|lead me|walk to|show me the way)\b/
  };

  // Words that carry the intent, not the place: removed before searching.
  var INTENT_WORDS = /\b(directions?|take me|get to|go to|how do i get|how to get|route|the way|way to|navigate|lead me|walk to|show me|how far|how long|is it|distance|nearest|closest|from here|to|please|can you|could you|i want|i need|tell me)\b/g;

  function normalise(text) {
    return String(text).toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function intentOf(text) {
    var t = normalise(text);
    var wordCount = t.split(' ').length;
    if (PATTERNS.greet.test(t) && wordCount <= 4) return 'greet';
    if (PATTERNS.thanks.test(t) && wordCount <= 5) return 'thanks';
    // "help" alone is a request for help; "help desk" is a place.
    if (PATTERNS.help.test(t) && !GSL.search.keyWords(t.replace(PATTERNS.help, '')).length) return 'help';
    if (PATTERNS.whereami.test(t)) return 'whereami';
    if (PATTERNS.nearest.test(t)) return 'nearest';
    if (PATTERNS.howfar.test(t)) return 'howfar';
    if (PATTERNS.directions.test(t)) return 'directions';
    return 'where';
  }

  function placeWords(text) {
    return normalise(text).replace(INTENT_WORDS, ' ').replace(/\s+/g, ' ').trim();
  }

  // ---- the assistant ---------------------------------------------------------

  function init(o) {
    var places = GSL.campus.places;
    var services = GSL.campus.services || {};
    var panel = o.panel;
    var log = panel.querySelector('.chat-log');
    var form = panel.querySelector('form');
    var input = form.querySelector('input');
    var actions = [];            // button handlers, by index, for every reply
    var voice = GSL.voice || { canSpeak: false, canListen: false };
    var speakBtn = panel.querySelector('.chat-speak');
    var micBtn = panel.querySelector('.chat-mic');
    var voiceTurn = false;       // the question being answered was spoken
    var stopListening = null;

    function readAloud() { return voice.canSpeak && voice.pref('answers'); }

    /** The words of a reply worth hearing: no buttons, chips or small print. */
    function spokenText(item) {
      var copy = item.cloneNode(true);
      Array.prototype.forEach.call(copy.querySelectorAll('.chat-acts,.chat-chips,.chat-note,.chat-alt'), function (n) { n.remove(); });
      Array.prototype.forEach.call(copy.querySelectorAll('li'), function (n) { n.textContent = n.textContent + '. '; });
      return copy.textContent;
    }

    function servicePoint(key) {
      var found = null;
      Object.keys(services).forEach(function (s) {
        services[s].points.forEach(function (p) { if (p.key === key) found = { service: s, point: p }; });
      });
      return found;
    }

    /** Directions request for a search row. */
    function requestFor(row) {
      if (row.svc && row.svc.key.indexOf('nearest:') === 0) return { nearestOf: row.svc.service, label: row.svc.label };
      if (row.svc) return { svc: row.svc.key, parent: row.id, label: row.label };
      return { place: row.id, room: row.kind === 'room' ? row.label : '' };
    }

    // ---- writing to the log

    function add(who, html) {
      var item = document.createElement('div');
      item.className = 'chat-msg ' + who;
      item.innerHTML = html;
      log.appendChild(item);
      log.scrollTop = log.scrollHeight;
      if (who === 'bot' && voice.canSpeak && (voiceTurn || readAloud())) voice.say(spokenText(item));
      return item;
    }

    function button(label, fn, kind) {
      actions.push(fn);
      return '<button type="button" class="chat-act' + (kind ? ' ' + kind : '') + '" data-act="' + (actions.length - 1) + '">' + esc(label) + '</button>';
    }

    function chips(list) {
      return '<div class="chat-chips">' + list.map(function (q) {
        return button(q, function () { ask(q); }, 'chip');
      }).join('') + '</div>';
    }

    function closeOnSmallScreens() {
      if (window.matchMedia && window.matchMedia('(max-width:720px)').matches) close();
    }

    function mapButtons(row) {
      var place = places[row.id];
      return '<div class="chat-acts">' +
        button('Show on map', function () { o.show(row); closeOnSmallScreens(); }) +
        (place && place.restricted ? '' : button('Directions', function () { directions(row, false); }, 'go')) +
        '</div>';
    }

    // ---- answers, all from the data

    /** One sentence (or two) about a row, from its data only. */
    function describe(row) {
      var place = places[row.id];
      if (row.svc && row.svc.key.indexOf('nearest:') === 0) {
        return 'I can find the ' + esc(row.svc.label.replace(/^nearest /i, '').toLowerCase()) + ' closest to you.';
      }
      if (row.svc) {
        var sp = servicePoint(row.svc.key);
        return '<b>' + esc(sp.point.name) + '</b>: ' + esc(sp.point.where);
      }
      if (row.kind === 'room') {
        var comma = row.label.indexOf(',');
        var name = comma > 0 ? row.label.slice(0, comma) : row.label;
        var detail = comma > 0 ? row.label.slice(comma + 1).trim() : '';
        return '<b>' + esc(name) + '</b> is in ' + esc(the(place.name)) + (detail ? ', ' + esc(GSL.search.placeDetail(detail)) : '') + '.';
      }
      return '<b>' + esc(place.name) + '</b>: ' + esc(place.desc) +
        (place.restricted ? ' <i>Students don&rsquo;t have access.</i>' : ' It&rsquo;s near ' + esc(the(place.near)) + '.');
    }

    /** Start a route and say how far it is, in words built from the result. */
    function directions(row, phraseAsDistance) {
      var result = o.router.to(requestFor(row));
      if (!result) return;
      closeOnSmallScreens();
      if (!result.ok) { add('bot', esc(result.text)); return; }
      if (result.arrived) { add('bot', 'You&rsquo;re already at ' + esc(result.spoken) + '.'); return; }
      var from = result.live ? 'from where you are' : 'from the place picked in the directions bar';
      add('bot', (phraseAsDistance
        ? cap(esc(result.spoken)) + ' is about <b>' + result.metres + ' m</b> ' + from + ', roughly ' + result.minutes + ' min on foot.'
        : 'Here&rsquo;s the way to ' + esc(result.spoken) + ': <b>' + result.metres + ' m</b>, about ' + result.minutes + ' min on foot.') +
        ' The route is on the map, with steps in the bar below it.' +
        (result.live ? '' : ' Turn on <b>My location</b> for directions from where you are.'));
    }

    /** Find the place in a question; null when nothing fits. */
    function lookup(text) {
      var words = placeWords(text);
      if (!words) return null;
      var rows = o.finder.query(words);
      var key = GSL.search.keyWords(words);
      if (!rows.length && key.length > 1) {
        // Drop words that match nothing on their own ("were", stray letters) and try again.
        var useful = key.filter(function (w) { return o.finder.query(w).length; });
        if (useful.length) rows = o.finder.query(useful.join(' '));
        if (!rows.length) {
          // Still nothing together: go with the word that finds the best match on
          // its own ("... the washroom" -> washroom), longer words first on a tie.
          var best = null;
          useful.forEach(function (w) {
            var r = o.finder.query(w);
            if (r.length && (!best || r[0].score > best.rows[0].score ||
                (r[0].score === best.rows[0].score && w.length > best.word.length))) best = { word: w, rows: r };
          });
          if (best) rows = best.rows;
        }
      }
      return rows.length ? rows : null;
    }

    function noMatch(text) {
      GSL.feedback && GSL.feedback.miss(text, 'chat');
      add('bot', 'I couldn&rsquo;t find &ldquo;' + esc(placeWords(text) || text) + '&rdquo; on the Makola campus map. ' +
        'Try a building or office, like the Registry, the Bookshop or the Dome.' +
        chips(['Where do I pay fees?', 'Nearest washroom', 'Where is the library?']));
    }

    function answer(text) {
      var intent = intentOf(text);

      if (intent === 'greet') {
        return add('bot', 'Hello! Ask me where something is on the Makola campus.' +
          chips(['Where do I pay fees?', 'Nearest washroom', 'Where am I?']));
      }
      if (intent === 'thanks') return add('bot', 'You&rsquo;re welcome. Anything else?');
      if (intent === 'help') {
        return add('bot', 'I know the buildings, offices, washrooms and the clinic on the Makola campus. You can ask:' +
          '<ul><li>where something is (&ldquo;where is the Registry?&rdquo;)</li>' +
          '<li>for directions (&ldquo;take me to the Dome&rdquo;)</li>' +
          '<li>how far it is (&ldquo;how far is the bookshop?&rdquo;)</li>' +
          '<li>for the nearest washroom</li><li>where you are, once <b>My location</b> is on</li></ul>');
      }
      if (intent === 'whereami') {
        var here = o.locator.describe();
        if (here.active && here.text) return add('bot', esc(here.text) + '.');
        return add('bot', 'Turn on your location and I&rsquo;ll show you on the map. Then ask me again.' +
          '<div class="chat-acts">' + button('Turn on My location', function () { o.locator.start(); closeOnSmallScreens(); }, 'go') + '</div>');
      }

      if (!GSL.search.keyWords(placeWords(text)).length) {
        // "I want to visit the" (often a voice question cut off): ask, don't guess.
        return add('bot', 'Which place would you like? Say or type its name, for example:' +
          chips(['Washroom', 'Registry', 'Library', 'The Dome', 'Canteen', 'Clinic']));
      }
      var rows = lookup(text);
      if (intent === 'nearest') {
        var serviceRow = rows && rows.filter(function (r) { return r.svc; })[0];
        if (!serviceRow) {
          // "nearest washroom" style questions only make sense for services.
          if (rows) { intent = 'directions'; } else { return noMatch(text); }
        } else {
          var key = serviceRow.svc.service;
          var many = services[key].points.length > 1;
          var row = many
            ? { id: serviceRow.id, label: 'Nearest ' + services[key].name.replace(/s$/, '').toLowerCase(), kind: 'service',
                svc: { service: key, key: 'nearest:' + key, label: 'Nearest ' + services[key].name.replace(/s$/, '').toLowerCase() } }
            : serviceRow;
          return directions(row, false);
        }
      }
      if (!rows) return noMatch(text);

      var top = rows[0];
      // "the washroom" means the closest one: answer with the way there.
      if (top.svc && top.svc.key.indexOf('nearest:') === 0) return directions(top, false);
      if (intent === 'directions') return directions(top, false);
      if (intent === 'howfar') return directions(top, true);

      // "where is ..."
      var others = rows.slice(1, 4).filter(function (r) { return r.score >= top.score - 8 && r.label !== top.label; });
      add('bot', describe(top) + mapButtons(top) +
        (others.length ? '<p class="chat-alt">Or did you mean:</p>' + '<div class="chat-chips">' + others.map(function (r) {
          return button(r.label.split(',')[0] + (r.sub && r.kind !== 'service' ? ' (' + r.sub + ')' : ''), function () {
            add('bot', describe(r) + mapButtons(r));
          }, 'chip');
        }).join('') + '</div>' : ''));
    }

    function ask(text, spoken) {
      text = String(text || '').trim().slice(0, 200);
      if (!text) return;
      add('me', esc(text));
      voiceTurn = !!spoken;
      try { answer(text); } finally { voiceTurn = false; }
    }

    // ---- voice: ask by speaking, hear the answers

    var VOICE_TROUBLE = {
      'not-allowed': 'Microphone access is blocked. Allow it in your browser settings, or type your question.',
      'service-not-allowed': 'Voice isn&rsquo;t available in this browser. Please type your question.',
      'audio-capture': 'I couldn&rsquo;t find a microphone. Please type your question.',
      'no-speech': 'I didn&rsquo;t hear anything. Tap the microphone and try again.',
      'network': 'Voice needs an internet connection on this phone. Please type your question.',
      'offline': 'Voice needs an internet connection on this phone. Please type your question.'
    };

    function setListening(on) {
      micBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      micBtn.classList.toggle('on', on);
      micBtn.setAttribute('aria-label', on ? 'Stop listening' : 'Ask by voice');
      input.placeholder = on ? 'Listening…' : 'e.g. Where do I pay fees?';
    }

    if (micBtn && voice.canListen) {
      micBtn.hidden = false;
      micBtn.addEventListener('click', function () {
        if (stopListening) { stopListening(); return; }
        setListening(true);
        input.value = '';
        stopListening = voice.listen({
          onInterim: function (text) { input.value = text; },
          onFinal: function (text) { input.value = ''; ask(text, true); },
          onEnd: function () { stopListening = null; setListening(false); },
          onError: function (code) {
            stopListening = null; setListening(false);
            add('bot', VOICE_TROUBLE[code] || 'Voice didn&rsquo;t work just now. Please type your question.');
          }
        });
      });
    }

    function showSpeak() {
      var on = readAloud();
      speakBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      speakBtn.classList.toggle('on', on);
      speakBtn.title = on ? 'Reading answers aloud (tap to stop)' : 'Read answers aloud';
    }
    if (speakBtn && voice.canSpeak) {
      speakBtn.hidden = false;
      showSpeak();
      speakBtn.addEventListener('click', function () {
        var on = voice.pref('answers', !readAloud());
        if (!on) voice.quiet();
        showSpeak();
        if (on) voice.say('I will read my answers aloud.', { interrupt: true });
      });
    }

    // ---- opening, closing, typing

    function open() {
      panel.hidden = false;
      o.launcher.setAttribute('aria-expanded', 'true');
      if (!log.children.length) {
        add('bot', 'Hi! I can help you find your way around the Makola campus. What are you looking for?' +
          chips(['Where do I pay fees?', 'Nearest washroom', 'Where am I?', 'Take me to the Dome']) +
          '<p class="chat-note">Questions I can&rsquo;t answer are saved without any personal details, so we can improve the map.' +
          (voice.canListen ? ' Spoken questions are turned into text by your browser&rsquo;s speech service.' : '') + '</p>');
      }
      input.focus();
    }

    function close() {
      if (stopListening) stopListening();
      panel.hidden = true;
      o.launcher.setAttribute('aria-expanded', 'false');
    }

    o.launcher.addEventListener('click', function () { if (panel.hidden) open(); else close(); });
    panel.querySelector('.chat-close').addEventListener('click', function () { close(); o.launcher.focus(); });
    panel.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.stopPropagation(); close(); o.launcher.focus(); }
    });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var text = input.value;
      input.value = '';
      ask(text);
    });
    log.addEventListener('click', function (event) {
      var b = event.target.closest('[data-act]');
      if (b && actions[+b.dataset.act]) actions[+b.dataset.act]();
    });

    return { open: open, close: close, ask: ask };
  }

  GSL.chat = { init: init, _intentOf: intentOf, _placeWords: placeWords };
}(window.GSL));
