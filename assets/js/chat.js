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
    bye: /^(bye|goodbye|good bye|see you|see ya|later|good night)\b/,
    who: /\b(who are you|what are you|your name|are you (a )?(bot|human|robot|person|real))\b/,
    lost: /\b(i'?m lost|i am lost|im lost|got lost|lost)\b/,
    help: /^(help|what can you do|what do you do|how does this work)\b/,
    arrived: /^((i'?m|i am|im) (here|there)( now)?|i('ve| have)? (arrived|reached|made it)( here| there)?|(we'?re|we are) here)$/,
    at: /^(i'?m|i am|im) (now |currently )?(at|in|by|near|outside|inside|standing (at|by|near|in)) (the )?(.+)$/,
    ack: /^(ok|okay|k|alright|all right|cool|great|nice|fine|good|perfect|got it|i see|noted|awesome)( then| thanks?)?$/,
    yes: /^(yes|yeah|yep|yh|ya|yes please|sure|ok yes|please do)$/,
    no: /^(no|nope|nah|no thanks|no thank you|not now|nothing|that'?s all|that is all|i'?m good|im good)$/,
    door: /\b(doors?|entrance|way in|enter|get in|go in|get inside)\b/,
    whereami: /\b(where am i|my location|where i am|am i on campus|which building am i)\b/,
    // Questions about the location feature itself, in everyday words.
    location: /\b(location|gps|blue dot|the dot|my dot|locate me|find me|tracking|turned (it )?on|switched (it )?on|not showing|can'?t see me|doesn'?t show)\b|\b(do|should|must) i (just )?(move|walk)\b|\b(have|need) to (move|walk)\b|\bmove (a little|a bit|around)\b/,
    hours: /\b(open|opens|opening|closes|closing|closed|hours|what time)\b/,   // not "close": "close to"
    contact: /\b(phone|number|email|e-mail|contact|call|whatsapp)\b/,
    nearest: /\b(nearest|closest)\b/,
    howfar: /\b(how far|how long|distance)\b/,
    directions: /\b(directions?|take me|get to|go to|how do i get|how to get|route|way to|navigate|lead me|walk to|show me the way)\b/
  };

  // Words that carry the intent, not the place: removed before searching.
  var INTENT_WORDS = /\b(directions?|take me|get to|go to|how do i get|how to get|route|the way|way to|navigate|lead me|walk to|show me|how far|how long|is it|distance|nearest|closest|from here|to|please|can you|could you|i want|i need|tell me)\b/g;

  function normalise(text) {
    return String(text).toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim()
      // Voice typing repeats itself ("I I don't know how how"): say each word once.
      .replace(/\b(\w+(?:'\w+)?)(?: \1\b)+/g, '$1');
  }

  function intentOf(text) {
    var t = normalise(text);
    var wordCount = t.split(' ').length;
    if (PATTERNS.greet.test(t) && wordCount <= 4) return 'greet';
    if (PATTERNS.thanks.test(t) && wordCount <= 5) return 'thanks';
    if (PATTERNS.bye.test(t) && wordCount <= 4) return 'bye';
    if (PATTERNS.who.test(t)) return 'who';
    if (PATTERNS.lost.test(t) && wordCount <= 6) return 'lost';
    // "help" alone is a request for help; "help desk" is a place.
    if (PATTERNS.help.test(t) && !GSL.search.keyWords(t.replace(PATTERNS.help, '')).length) return 'help';
    // About location itself, unless it's really a route request ("take me to X from my location").
    var routeAsk = PATTERNS.directions.test(t) || PATTERNS.nearest.test(t) || PATTERNS.howfar.test(t);
    if ((PATTERNS.whereami.test(t) || PATTERNS.location.test(t)) && !routeAsk) return 'whereami';
    if (PATTERNS.contact.test(t)) return 'contact';
    if (PATTERNS.hours.test(t)) return 'hours';
    if (PATTERNS.arrived.test(t)) return 'arrived';
    if (PATTERNS.at.test(t) && !/\b(where|take|how|directions?|nearest|closest)\b/.test(t)) return 'at';
    if (PATTERNS.ack.test(t)) return 'ack';
    if (PATTERNS.yes.test(t)) return 'yes';
    if (PATTERNS.no.test(t)) return 'no';
    // "the door" / "where's the entrance": about getting in, with no other place named.
    if (PATTERNS.door.test(t) && !GSL.search.keyWords(t.replace(PATTERNS.door, ' ')).length) return 'door';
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

    var lastRow = null;          // the place we were last talking about ("how far is it?")
    var hinted = false;          // said once already: turn on My location
    var turn = 0;
    /** A little variety, so replies don't all sound the same. */
    function one(list) { turn++; return list[turn % list.length]; }

    function walk(minutes) { return minutes <= 1 ? 'a minute&rsquo;s walk' : minutes + ' minutes&rsquo; walk'; }
    function isAre(name) { return /[^s]s$/i.test(name) ? 'are' : 'is'; }
    function sorry(text) { return 'Sorry, ' + text.charAt(0).toLowerCase() + text.slice(1); }

    /** One sentence (or two) about a row, from its data only. */
    function describe(row) {
      var place = places[row.id];
      lastRow = row;
      if (row.svc && row.svc.key.indexOf('nearest:') === 0) {
        return 'I can find the ' + esc(row.svc.label.replace(/^nearest /i, '').toLowerCase()) + ' closest to you.';
      }
      if (row.svc) {
        var sp = servicePoint(row.svc.key);
        return 'The <b>' + esc(sp.point.name) + '</b>: ' + esc(sp.point.where);
      }
      if (row.kind === 'room') {
        var comma = row.label.indexOf(',');
        var name = comma > 0 ? row.label.slice(0, comma) : row.label;
        var detail = comma > 0 ? row.label.slice(comma + 1).trim() : '';
        return 'The <b>' + esc(name) + '</b> ' + isAre(name) + ' in ' + esc(the(place.name)) +
          (detail ? ', ' + esc(GSL.search.placeDetail(detail)) : '') + '.';
      }
      return '<b>' + esc(place.name) + '</b>: ' + esc(place.desc) +
        (place.restricted ? ' <i>Students don&rsquo;t have access.</i>' : ' It&rsquo;s near ' + esc(the(place.near)) + '.');
    }

    /** Start a route and say how far it is, in words built from the result. */
    function directions(row) {
      lastRow = row;
      var result = o.router.to(requestFor(row));
      if (!result) return;
      closeOnSmallScreens();
      if (!result.ok) { add('bot', esc(sorry(result.text))); return; }
      if (result.arrived) { add('bot', 'Good news: you&rsquo;re already at ' + esc(result.spoken) + '.'); return; }
      var hint = !result.live && !hinted;
      if (hint) hinted = true;
      var fromPicked = !result.live && result.from;
      add('bot', cap(esc(result.spoken)) + ' ' + isAre(result.spoken.split(' in ')[0]) +
        (fromPicked ? ' <b>' + result.metres + ' m</b> from ' + esc(the(result.from)) + ', about '
                    : ' about <b>' + result.metres + ' m</b> away, ') + walk(result.minutes) + '. ' +
        one(['Follow the dashes on the map.', 'Just follow the dashes on the map.', 'The dashes on the map show the way.']) +
        (hint ? ' <span class="chat-alt">Turn on <b>My location</b> to start from where you are.</span>' : ''));
    }

    function locationButton() {
      return '<div class="chat-acts">' + button('Turn on My location', function () { o.locator.start(); closeOnSmallScreens(); }, 'go') + '</div>';
    }

    var SUGGEST = ['Washroom', 'Registry', 'Library', 'The Dome', 'Canteen', 'Clinic'];

    /**
     * "Is my location working? Do I need to move?" — what the location state
     * means and what to do next, in plain words. `t` is the normalised question.
     */
    function locationHelp(t) {
      var s = o.locator.status ? o.locator.status() : { status: o.locator.describe().active ? 'on-campus' : 'off' };
      var asksMove = /\b(move|walk|stand|go somewhere)\b/.test(t);
      var noMove = asksMove ? ' You don&rsquo;t need to walk around.' : '';
      var whereTo = ' Where would you like to go?' + chips(SUGGEST);
      switch (s.status) {
        case 'off':
          return 'Your location isn&rsquo;t on yet. Tap the button below and allow it when your phone asks.' + locationButton();
        case 'finding':
          return 'It&rsquo;s on. I&rsquo;m just waiting for your phone to find you, which can take a few seconds (longer indoors).' + noMove;
        case 'no-fix':
          return 'Your phone hasn&rsquo;t found you yet. Check that Location is switched on in your phone&rsquo;s settings, then step outside or near a window.' +
            (asksMove ? ' No need to walk around.' : '');
        case 'blocked':
          return 'Your phone is blocking location for this page. Tap the icon next to the web address, allow Location, then tap My location again.' +
            '<p class="chat-alt">On iPhone: Settings &rsaquo; Privacy &amp; Security &rsaquo; Location Services &rsaquo; Safari Websites.</p>';
        case 'unsupported':
          return 'Sorry, this browser can&rsquo;t share your location. Try opening the map in Chrome or Safari.';
        case 'off-campus':
          return 'Thanks, your location is on. Right now your phone puts you outside the Makola campus, so I can&rsquo;t show you on the map yet.' +
            (asksMove ? ' You don&rsquo;t need to move around: the blue dot appears by itself once you&rsquo;re on campus.'
                      : ' The blue dot appears by itself once you&rsquo;re on campus.') +
            '<div class="chat-acts"><a class="chat-act" href="' + esc(s.mapsUrl) + '" target="_blank" rel="noopener">Directions to campus in Google Maps</a></div>';
        case 'weak':
          return 'Your location is on, but the signal is weak right now (about ' + s.accuracyM + ' m out), so I can&rsquo;t tell which building you&rsquo;re in.' +
            ' Step into the open or near a window and it will sharpen.' + (asksMove ? ' No need to walk around.' : '');
        case 'lost-signal':
          return 'I lost your signal for a moment, which is normal indoors. The map shows where I last saw you, and it will update by itself.';
        case 'in':
          return 'You&rsquo;re in ' + esc(the(s.place)) + '.' + (asksMove ? ' No need to move, I can see you.' : '') + whereTo;
        case 'near':
          return 'You&rsquo;re near ' + esc(the(s.place)) + '.' + (asksMove ? ' No need to move, I can see you.' : '') + whereTo;
        default:
          return 'You&rsquo;re on campus, between buildings.' + (asksMove ? ' No need to move, I can see you.' : '') + whereTo;
      }
    }

    /** Small talk and follow-ups. Returns true when handled. */
    function conversation(intent, text) {
      var t = normalise(text);
      switch (intent) {
        case 'bye': add('bot', one(['Bye! Safe walking.', 'Take care. Bye!'])); return true;
        case 'who':
          add('bot', 'I&rsquo;m the campus map assistant. I know my way around the Makola campus: buildings, offices, washrooms and the clinic.');
          return true;
        case 'ack': add('bot', one(['Great. Anything else?', 'Okay. Anything else you need?', 'Alright. Anything else?'])); return true;
        case 'no': add('bot', one(['No problem. I&rsquo;m here if you need me.', 'Alright. Just ask if you need anything.'])); return true;
        case 'yes':
          if (lastRow) { directions(lastRow); return true; }
          add('bot', 'Sure. What are you looking for?' + chips(SUGGEST)); return true;
        case 'lost':
          add('bot', 'No worries. ' + locationHelp(t)); return true;
        case 'arrived':
          if (o.router.showing()) { add('bot', one(['Great, you made it! Anything else?', 'Nice, you&rsquo;re there. Anything else?'])); return true; }
          add('bot', 'Great! Where would you like to go next?' + chips(SUGGEST)); return true;
        case 'at': {
          var spot = t.match(PATTERNS.at)[6];
          var rows = lookup(spot);
          var name = rows && rows[0].kind !== 'service' ? o.router.startAtPlace(rows[0].id) : '';
          if (name) {
            add('bot', 'Okay, you&rsquo;re at ' + esc(the(name)) + '. ' +
              (o.router.showing() ? 'I&rsquo;ve updated the route from there.' : 'Where would you like to go?' + chips(SUGGEST)));
            return true;
          }
          add('bot', 'Sorry, I don&rsquo;t know that spot. Turn on your location and I&rsquo;ll find you.' + locationButton());
          return true;
        }
        case 'door':
          if (lastRow && places[lastRow.id]) {
            var to = the(places[lastRow.id].name);
            if (o.router.showing()) { add('bot', 'The dashes on the map end at the way in to ' + esc(to) + '.'); return true; }
            add('bot', 'I&rsquo;ll show you the way in to ' + esc(to) + '.');
            directions(lastRow);
            return true;
          }
          add('bot', 'Which building do you want to get into? Tell me and I&rsquo;ll show you the way in.' + chips(SUGGEST));
          return true;
      }
      return false;
    }

    /** Find the place in a question; null when nothing fits. */
    function lookup(text) {
      var words = placeWords(text);
      if (!words) return null;
      // "from my location" / "from here" says where to start, not where to go.
      words = words.replace(/\bfrom (my location|where i am|here)\b/g, ' ').replace(/\s+/g, ' ').trim();
      if (!words) return null;
      var key = GSL.search.keyWords(words);
      var rows = o.finder.query(words);
      if (!rows.length && key.length > 1) {
        // Drop words that match nothing on their own ("were", stray letters) and try again.
        var useful = key.filter(function (w) { return o.finder.query(w).length; });
        if (useful.length) rows = o.finder.query(useful.join(' '));
        // A long sentence where only a word or so matches anything is too
        // vague to guess from ("my friend said ... the big tree"): ask instead.
        if (!rows.length && key.length >= 4 && useful.length * 2 < key.length) return null;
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
      var what = GSL.search.keyWords(placeWords(text)).join(' ') || text;
      if (what.split(' ').length >= 4) {
        // A long question we can't place: ask what they need instead of quoting it back.
        add('bot', 'Sorry, I didn&rsquo;t quite get that. Are you looking for a place, or do you need help with your location?' +
          chips(['Find a place', 'Help with my location', 'Nearest washroom']));
        return;
      }
      add('bot', one(['Sorry, I don&rsquo;t know &ldquo;' + esc(what) + '&rdquo; yet.',
                      'Sorry, I couldn&rsquo;t find &ldquo;' + esc(what) + '&rdquo; on the campus map.']) +
        ' I can help with buildings, offices, washrooms and the clinic.' +
        chips(['Where do I pay fees?', 'Nearest washroom', 'Where is the library?']));
    }

    function answer(text) {
      var intent = intentOf(text);

      if (intent === 'greet') {
        return add('bot', one(['Hello! What are you looking for?', 'Hi! Where would you like to go?']) +
          chips(['Where do I pay fees?', 'Nearest washroom', 'Where am I?']));
      }
      if (intent === 'thanks') return add('bot', one(['You&rsquo;re welcome!', 'Anytime.', 'Happy to help.']));
      if (conversation(intent, text)) return;
      if (intent === 'help') {
        return add('bot', 'I know the buildings, offices, washrooms and the clinic on the Makola campus. You can ask:' +
          '<ul><li>where something is (&ldquo;where is the Registry?&rdquo;)</li>' +
          '<li>for directions (&ldquo;take me to the Dome&rdquo;)</li>' +
          '<li>how far it is (&ldquo;how far is the bookshop?&rdquo;)</li>' +
          '<li>for the nearest washroom</li><li>where you are, once <b>My location</b> is on</li></ul>');
      }
      if (intent === 'whereami') return add('bot', locationHelp(normalise(text)));
      if (intent === 'contact' || intent === 'hours') {
        var rest = normalise(text).replace(PATTERNS[intent], ' ');
        var found = GSL.search.keyWords(placeWords(rest)).length ? lookup(rest) : null;
        var about = found ? found[0] : lastRow;
        var name = about ? (about.kind === 'room' ? about.label.split(',')[0] : about.svc ? about.label : places[about.id].name) : '';
        var missing = intent === 'hours' ? 'opening times' : 'phone numbers or contact details';
        if (!about) return add('bot', 'Sorry, I don&rsquo;t have ' + missing + ' yet. I can tell you where places are on campus.');
        add('bot', 'Sorry, I don&rsquo;t have ' + missing + ' for ' + esc(the(name)) + ' yet. Here&rsquo;s where it is: ' +
          describe(about) + mapButtons(about));
        return;
      }

      if (!GSL.search.keyWords(placeWords(text).replace(/\b(it|there|that|this)\b/g, ' ')).length) {
        // "how far is it?" / "take me there": the place we were just talking about.
        if (lastRow && /\b(it|there|that|this)\b/.test(normalise(text))) {
          if (intent === 'where') return add('bot', describe(lastRow) + mapButtons(lastRow));
          return directions(lastRow);
        }
        // "I want to visit the" (often a voice question cut off): ask, don't guess.
        return add('bot', 'Sure, which place? For example:' + chips(SUGGEST));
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

  GSL.chat = { init: init, _intentOf: intentOf, _placeWords: placeWords, _patterns: PATTERNS };
}(window.GSL));
