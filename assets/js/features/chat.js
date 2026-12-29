/**
 * chat.js — the campus assistant: ask in your own words, get an answer built
 * only from the campus data.
 *
 * There is no AI model here. A question is sorted by a few plain patterns
 * (where is, directions, how far, nearest, where am I, hello, thanks, help,
 * emergency, step-free, washroom, food), the place is found with GSL.search,
 * and the reply is filled into a fixed sentence from that place's data. So it
 * can never invent a room: if the data doesn't have it, it says so.
 *
 * "from X to Y" / "to Y from X" set both ends of a route. Without a stated
 * start, the reply says which start is used ("from the Main Entrance").
 *
 * A match has to be confident (an exact or starts-with word, or a single
 * typo); anything looser, off-topic, or not in English gets "Sorry, I can only
 * help with places on campus" and suggestions, never a guess.
 *
 *   GSL.chat.init({ finder, router, show, launcher, panel, onAnswer, onState });
 *     show(row)        puts a search row on the map (highlight + details card)
 *     onAnswer(info)   called after each reply ({ route: bool, text })
 *     onState(state)   'open' | 'min' | 'closed' whenever the panel changes
 *
 * The panel is a sheet that can be made small: a one-line bar showing the
 * latest answer, so the answer and the route on the map can be seen together.
 * Where it would cover the map (below 1180 px) it traps focus while open.
 */
(function (GSL) {
  'use strict';

  var esc = function (t) { return GSL.map.esc(t); };
  // "the Canteen", but "Lecture Hall 1" and "Canteen 2": a numbered name takes no "the".
  function the(name) { return /^the /i.test(name) || /\s\d+[a-z]?$/i.test(name) ? name : 'the ' + name; }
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
    directions: /\b(directions?|take me|get to|go to|how do i get|how to get|route|way to|navigate|lead me|walk to|show me the way)\b/,

    // Someone is hurt or in danger: straight to the clinic, short and clear.
    fire: /\b(fire|fires)\b/,
    emergency: /\b(emergency|emergencies|hurt|hurting|injured|injury|injuries|first aid|faint|fainted|fainting|bleeding|blood|collapsed|accident|unconscious|ambulance|can'?t breathe|cannot breathe)\b/,
    // Step-free needs: switch Step-free on and answer about that route.
    access: /\b(wheel ?chairs?|disabled|disability|step[- ]?free|stairs?[- ]?free|stress[- ]?free|no[- ]stairs|ramps?|lifts?|elevators?|stairs|accessible|accessibility|crutch(es)?|mobility)\b/,
    washroom: /\b(toilets?|washrooms?|restrooms?|wc|bathrooms?|loo|urinal|ladies|gents)\b/,
    food: /\b(cafeteria|canteen|food|eat|eating|lunch|breakfast|dinner|hungry|snacks?|chop bar|dining|refreshments?)\b/,
    urgent: /\b(urgent|urgently|quick|quickly|now|asap|hurry|fast|desperate|desperately|immediately|right away)\b/,
    // Clearly not about the campus.
    offTopic: /\b(weather|rain|raining|temperature|forecast|news|football|soccer|joke|song|music|movie|bitcoin|exchange rate|politics)\b/,
    here: /^(here|my location|where i am|where i'?m standing|me|my position|current location)$/
  };

  // Words that carry the intent, not the place: removed before searching.
  var INTENT_WORDS = /\b(directions?|take me|get to|go to|how do i get|how to get|route|the way|way to|navigate|lead me|walk to|show me|how far|how long|is it|distance|nearest|closest|from here|to|please|can you|could you|i want|i need|tell me|urgent|urgently|quick|quickly|now|asap|hurry|fast)\b/g;

  function normalise(text) {
    return String(text).toLowerCase().replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim()
      // Voice typing repeats itself ("I I don't know how how"): say each word once.
      .replace(/\b(\w+(?:'\w+)?)(?: \1\b)+/g, '$1');
  }

  /** Letters outside Latin script (Twi's ɛ and ɔ, and so on): not something we can read yet. */
  function foreignScript(text) { return /[^\u0000-ɏ\s‘’“”–—]/.test(text); }

  function intentOf(text) {
    var t = normalise(text);
    var wordCount = t.split(' ').length;
    if (PATTERNS.greet.test(t) && wordCount <= 4) return 'greet';
    if (PATTERNS.thanks.test(t) && wordCount <= 5) return 'thanks';
    if (PATTERNS.bye.test(t) && wordCount <= 4) return 'bye';
    if (PATTERNS.who.test(t)) return 'who';
    if (PATTERNS.fire.test(t)) return 'fire';
    if (PATTERNS.emergency.test(t)) return 'emergency';
    if (PATTERNS.lost.test(t) && wordCount <= 6) return 'lost';
    // "help" alone is a request for help; "help desk" is a place.
    if (PATTERNS.help.test(t) && !GSL.search.keyWords(t.replace(PATTERNS.help, '')).length) return 'help';
    // About location itself, unless it's really a route request ("take me to X from my location").
    var routeAsk = PATTERNS.directions.test(t) || PATTERNS.nearest.test(t) || PATTERNS.howfar.test(t) || /\bfrom\b/.test(t);
    if ((PATTERNS.whereami.test(t) || PATTERNS.location.test(t)) && !routeAsk) return 'whereami';
    if (PATTERNS.contact.test(t)) return 'contact';
    if (PATTERNS.hours.test(t)) return 'hours';
    if (PATTERNS.arrived.test(t)) return 'arrived';
    if (PATTERNS.at.test(t) && !/\b(where|take|how|directions?|nearest|closest|from)\b/.test(t)) return 'at';
    if (PATTERNS.ack.test(t)) return 'ack';
    if (PATTERNS.yes.test(t)) return 'yes';
    if (PATTERNS.no.test(t)) return 'no';
    // "the door" / "where's the entrance": about getting in, with no other place named.
    if (PATTERNS.door.test(t) && !GSL.search.keyWords(t.replace(PATTERNS.door, ' ')).length) return 'door';
    if (PATTERNS.nearest.test(t)) return 'nearest';
    if (PATTERNS.howfar.test(t)) return 'howfar';
    if (PATTERNS.directions.test(t) || /\bfrom .+ to /.test(t)) return 'directions';
    return 'where';
  }

  function placeWords(text) {
    return normalise(text).replace(INTENT_WORDS, ' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * "from X to Y", "to Y from X", "Y from X": the start and the destination as
   * the walker said them (either may be ''), or null when no start was given.
   */
  function splitRoute(t) {
    // "I am at the canteen, where is the washroom" / "I'm near the Dome take me to ..."
    var m = t.match(/^(?:i'?m|i am|im) (?:now |currently |standing )?(?:at|in|by|near|outside|inside) (.+?) (?:and |so )?((?:where|how|take|show|which|what|find|directions?|is there|any|nearest|closest|i need|i want|can you|tell me)\b.*)$/);
    if (m) return { origin: m[1], dest: m[2] };
    // "closest toilet to the library" / "nearest washroom near the Dome"
    m = t.match(/^(.*?\b(?:nearest|closest)\b.*?) (?:to|near) (?!get\b|go\b|walk\b)(.+)$/);
    if (m) return { origin: m[2], dest: m[1] };
    m = t.match(/^(.*?)\bfrom (.+?) (?:to|towards|and go to) (.+)$/);
    if (m) return { origin: m[2], dest: m[1] + ' ' + m[3] };
    m = t.match(/^(.*?)\b(?:to|towards) (.+?) from (.+)$/);
    if (m) return { origin: m[3], dest: m[1] + ' ' + m[2] };
    m = t.match(/^(.*?)\bfrom (.+)$/);
    if (m) return { origin: m[2], dest: m[1] };
    return null;
  }

  // ---- the panel -------------------------------------------------------------

  var ICON = {
    chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.5-4.9A8 8 0 1 1 21 12z"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    speak: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z"/><path class="wave" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>'
  };

  /**
   * Build the Ask button and the assistant panel, so a page only says where
   * they go: the button is appended to `launcherIn`, the panel to `panelIn`.
   */
  function build(launcherIn, panelIn) {
    var launcher = document.createElement('button');
    launcher.className = 'chat-launch';
    launcher.id = 'chatLaunch';
    launcher.type = 'button';
    launcher.setAttribute('aria-expanded', 'false');
    launcher.setAttribute('aria-controls', 'chatPanel');
    launcher.setAttribute('aria-label', 'Ask about the campus');
    launcher.innerHTML = ICON.chat + '<span>Ask</span>';
    var panel = document.createElement('section');
    panel.className = 'chat-panel';
    panel.id = 'chatPanel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'chatTitle');
    panel.hidden = true;
    panel.innerHTML =
      '<div class="chat-head">' +
        '<h2 id="chatTitle">Ask about the campus</h2>' +
        '<button type="button" class="chat-peek" data-voice-keep aria-label="Show the whole conversation"></button>' +
        '<button type="button" class="chat-min" data-voice-keep aria-label="Make the assistant smaller" title="Make smaller">' + ICON.down + '</button>' +
        '<button type="button" class="chat-speak" aria-pressed="false" aria-label="Read answers aloud" title="Read answers aloud" hidden>' + ICON.speak + '</button>' +
        '<button type="button" class="chat-close" aria-label="Close the assistant">' + ICON.close + '</button>' +
      '</div>' +
      '<p class="chat-voice-status" role="status" hidden></p>' +
      '<div class="chat-log" role="log" aria-live="polite"></div>' +
      '<form class="chat-form" autocomplete="off">' +
        '<input type="text" aria-label="Your question" maxlength="200">' +
        '<button type="button" class="chat-mic" aria-label="Ask by voice" aria-pressed="false" title="Ask by voice" hidden>' + ICON.mic + '</button>' +
        '<button type="submit">Send</button>' +
      '</form>';
    launcherIn.appendChild(launcher);
    panelIn.appendChild(panel);
    return { launcher: launcher, panel: panel };
  }

  // ---- the assistant ---------------------------------------------------------

  function init(o) {
    var places = GSL.campus.places;
    var services = GSL.campus.services || {};
    var groups = GSL.campus.groups || {};
    var notices = GSL.campus.notices || {};   // campus-wide facts with no map point ("washrooms on every floor")
    if (!o.panel) {
      var built = build(o.launcherIn, o.panelIn);
      o.launcher = built.launcher;
      o.panel = built.panel;
    }
    var panel = o.panel;
    var log = panel.querySelector('.chat-log');
    var form = panel.querySelector('form');
    var input = form.querySelector('input');
    var actions = [];            // button handlers, by index, for every reply
    var voice = GSL.voice || { canSpeak: false, canListen: false };
    var speakBtn = panel.querySelector('.chat-speak');
    var micBtn = panel.querySelector('.chat-mic');
    var voiceStatus = panel.querySelector('.chat-voice-status');
    var peek = panel.querySelector('.chat-peek');
    var minBtn = panel.querySelector('.chat-min');
    var release = null;          // gives focus back when the open sheet closes
    var state = 'closed';
    var voiceTurn = false;       // the question being answered was spoken
    var listening = null;
    var routed = false;          // this reply drew a route
    var keepStepFree = false;    // "wheelchair" with no place yet: keep Step-free for the next question

    function readAloud() { return voice.canSpeak && voice.pref('answers'); }

    /** The words of a reply worth hearing: no buttons, chips, small print, step lists or long lists. */
    function spokenText(item) {
      var copy = item.cloneNode(true);
      // Suggestion buttons are read out as a list, so "For example:" is never left
      // hanging: "For example: Washrooms, Registry, Library, or Clinic."
      Array.prototype.forEach.call(copy.querySelectorAll('.chat-chips'), function (n) {
        var names = Array.prototype.map.call(n.querySelectorAll('button'), function (b) {
          return b.textContent.trim().replace(/[?.!]+$/, '');
        }).filter(Boolean);
        var list = names.length > 1 ? names.slice(0, -1).join(', ') + ', or ' + names[names.length - 1] : names.join('');
        var mark = document.createTextNode('\u0000');
        n.replaceWith(mark);
        var before = copy.textContent.split('\u0000')[0];
        mark.textContent = list ? (/:\s*$/.test(before) ? ' ' : ' For example: ') + list + '.' : '';
      });
      Array.prototype.forEach.call(copy.querySelectorAll('.chat-acts,.chat-note,.chat-alt,.chat-steps,.chat-list'), function (n) { n.remove(); });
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

    /** The building a row is in (for a start point). */
    function placeOf(row) { return row.svc ? row.id : row.id; }

    // ---- writing to the log

    /**
     * Add a message. `say` is what to read aloud instead of the whole text (a
     * route reply reads only its one-line summary; the steps stay on screen),
     * or false to read nothing.
     */
    function add(who, html, kind, say) {
      var item = document.createElement('div');
      item.className = 'chat-msg ' + who + (kind ? ' ' + kind : '');
      item.innerHTML = html;
      log.appendChild(item);
      log.scrollTop = log.scrollHeight;
      if (who === 'bot' && peek) peek.textContent = spokenText(item).replace(/\s+/g, ' ').trim();
      if (who === 'bot' && say !== false && voice.canSpeak && (voiceTurn || readAloud())) voice.say(say || spokenText(item));
      return item;
    }

    // ---- what a route reply says out loud

    function metresWords(n) { return n === 1 ? '1 metre' : n + ' metres'; }
    function walkWords(minutes) { return minutes <= 1 ? 'about a minute\u2019s walk' : 'about ' + minutes + ' minutes\u2019 walk'; }
    function fromPlain(result) { return result.from ? 'from ' + the(result.from) : ''; }
    /** While Speak directions is on, the route voice announces the route: the chat stays quiet. */
    function navigating() { return !!(voice.canSpeak && voice.pref && voice.pref('guide')); }
    /** The one line a route reply reads aloud ("Directions from X to Y: 115 metres, about a minute's walk."). */
    function routeSay(result, lead) {
      if (navigating()) return false;
      return (lead || (result.stepFree ? 'Route with no stairs ' : 'Directions ')) + fromPlain(result) + ' to ' + result.spoken + ': ' +
        metresWords(result.metres) + ', ' + walkWords(result.minutes) + '.';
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

    function mapButtons(row) {
      var place = places[row.id];
      return '<div class="chat-acts">' +
        button('Show on map', function () { o.show(row); }) +
        (place && (place.restricted || place.hazard) ? '' : button(o.router.wordsOnly ? 'How to find it' : 'Directions', function () { directions(row); }, 'go')) +
        '</div>';
    }

    // ---- answers, all from the data

    var lastRow = null;          // the place we were last talking about ("how far is it?")
    var hinted = false;          // said once already: how to change where routes start
    var startSaid = false;       // the walker has told us where they are
    var turn = 0;
    /** A little variety, so replies don't all sound the same. */
    function one(list) { turn++; return list[turn % list.length]; }

    function walk(minutes) { return minutes <= 1 ? 'about a minute&rsquo;s walk' : 'about ' + minutes + ' minutes&rsquo; walk'; }
    function isAre(name) { return /[^s]s$/i.test(name) ? 'are' : 'is'; }
    function sorry(text) { return 'Sorry, ' + text.charAt(0).toLowerCase() + text.slice(1); }

    /**
     * What this campus's assistant talks about, from the campus data: its
     * name, example places for the hints, suggestion buttons, where to send
     * people for help, and its clinic, if it has one. GSL.campus.assistant may
     * set any of these; the rest come from the places, services and groups.
     */
    function profile() {
      var cfg = GSL.campus.assistant || {};
      var ids = Object.keys(places).filter(function (id) {
        var p = places[id];
        return !p.hazard && !p.restricted && p.audience !== 'staff' && !p.open;
      });
      if (!ids.length) ids = Object.keys(places);
      function nth(i) { return the(places[ids[Math.min(i, ids.length - 1)]].name); }
      var clinic = services.clinic && services.clinic.points[0];
      var washroomInfo = services.washroom || notices.washrooms;
      var has = [].concat(washroomInfo ? ['Washrooms'] : [], groups.food ? ['Where to eat'] : [], clinic ? ['Clinic'] : []);
      var knows = ['buildings'].concat(washroomInfo ? ['washrooms'] : [], groups.food ? ['places to eat'] : [], clinic ? ['the clinic'] : []);
      return {
        name: GSL.campus.name || 'this',
        knows: cfg.knows || knows.join(', ').replace(/, ([^,]*)$/, ' and $1'),
        suggest: cfg.suggest || has.concat(ids.map(function (id) { return places[id].name; })).slice(0, 6),
        intro: cfg.intro || ['Where is ' + nth(0) + '?'].concat(has.slice(0, 2), ['Take me to ' + nth(1)]),
        at: cfg.at || nth(0), from: cfg.from || nth(1), to: cfg.to || nth(0), where: cfg.where || nth(0),
        askAt: (GSL.campus.routes && GSL.campus.routes.askAt) || 'Please ask a member of staff.',
        helpDesk: cfg.helpDesk || null, helpDeskText: cfg.helpDeskText || '',
        clinic: clinic ? { svc: clinic.key, parent: clinic.parent, label: clinic.name } : null
      };
    }

    var A = profile();
    var SUGGEST = A.suggest;
    input.placeholder = 'e.g. ' + A.intro[0];
    var FALLBACK = 'Sorry, I can only help with places on campus.';

    function nameOf(row) {
      return row.kind === 'room' ? row.label.split(',')[0] : row.svc ? row.label : places[row.id].name;
    }

    /** One sentence (or two) about a row, from its data only. */
    function describe(row) {
      var place = places[row.id];
      lastRow = row;
      if (row.svc && row.svc.key.indexOf('nearest:') === 0) {
        return 'There are ' + services[row.svc.service].points.length + ' ' + esc(services[row.svc.service].name.toLowerCase()) + ' on campus. Ask for directions and I&rsquo;ll compare them from where your route starts.';
      }
      if (row.svc) {
        var sp = servicePoint(row.svc.key);
        return 'The <b>' + esc(sp.point.name) + '</b> (in ' + esc(the(places[sp.point.parent].name)) + '): ' + esc(sp.point.where);
      }
      if (row.kind === 'room') {
        var comma = row.label.indexOf(',');
        var name = comma > 0 ? row.label.slice(0, comma) : row.label;
        var detail = comma > 0 ? row.label.slice(comma + 1).trim() : '';
        return 'The <b>' + esc(name) + '</b> ' + isAre(name) + ' in ' + esc(the(place.name)) +
          (detail ? ', ' + esc(GSL.search.placeDetail(detail)) : '') + '.';
      }
      if (place.hazard) {
        return '<b>' + esc(place.name) + '</b> is a hazard, not somewhere to go: ' + esc(place.desc);
      }
      // Makola places carry `desc` and `near`; the other campuses `sub` and `where`.
      var about = place.desc || [place.sub, place.where].filter(Boolean).join('. ');
      return '<b>' + esc(place.name) + '</b>: ' + esc(about) +
        (place.restricted ? ' <i>Students don&rsquo;t have access.</i>' : place.near ? ' It&rsquo;s near ' + esc(the(place.near)) + '.' : '');
    }

    /** "from the Main Entrance", for the start a result used. */
    function fromWords(result) {
      return result.from ? 'from ' + esc(the(result.from)) : '';
    }

    /** Once per conversation: how to start somewhere else. */
    function locationHint() {
      if (hinted || startSaid || o.router.wordsOnly) return '';
      hinted = true;
      return ' <span class="chat-alt">Starting somewhere else? Tell me where you are (&ldquo;I&rsquo;m at ' + esc(A.at) + '&rdquo;) or pick it in <b>From</b>.</span>';
    }

    /** A refusal or failure from the router, said inside the chat. */
    function refusal(result, request) {
      var html = esc(sorry(result.text));
      if (result.kind === 'steps' || result.kind === 'unknown' || result.kind === 'no-exit') {
        html += '<div class="chat-acts">' + button('Show the route with stairs', function () {
          var again = o.router.to(request, { stepFree: false });
          if (again && again.ok) { routed = true; add('bot', 'Here is the route with stairs ' + fromWords(again) + ': <b>' + again.metres + ' m</b>, ' + walk(again.minutes) + '.'); }
        }) + '</div>';
      }
      add('bot', html, 'warn');
    }

    function sayRoomDirections(result, ctx, row) {
      if (result.kind !== 'words') return false;
      add('bot', (ctx.stepFree ? '<p>' + indoorAccessNote() + '</p>' : '') + esc(result.text) +
        (row ? '<div class="chat-acts">' + button('Show on map', function () { o.show(row); }) + '</div>' : ''));
      return true;
    }

    /**
     * Start a route and say how far it is, in words built from the result.
     * @param {object} row  a search row
     * @param {object} [ctx] { origin: place id the walker named, stepFree, urgent, extra (html after) }
     */
    function directions(row, ctx) {
      ctx = ctx || {};
      lastRow = row;
      var request = requestFor(row);
      var result = o.router.to(request, routeOptions(ctx));
      if (!result) return;
      if (sayRoomDirections(result, ctx, row)) return;
      if (!result.ok) { refusal(result, request); return; }
      routed = true;
      if (result.arrived) { add('bot', 'Your route starts at ' + esc(result.spoken) + ' (From: ' + esc(the(result.from || o.router.start().name)) + '). Tell me where you are to start somewhere else.'); return; }
      add('bot', (result.stepFree ? '<b>Route with no stairs</b> ' : 'Directions ') + fromWords(result) + ' to ' + esc(result.spoken) + ': <b>' +
        result.metres + ' m</b>, ' + walk(result.minutes) + '.' + stepsHtml(result) +
        (ctx.extra || '') + locationHint(result), '', routeSay(result));
    }

    /**
     * The way there in words: the drawn route's own steps (the same list the
     * directions card shows), so chat and map always agree. They start from
     * the stated or picked start.
     */
    function stepsHtml(result) {
      if (!(result && result.steps && result.steps.length)) return '';
      var draft = GSL.campus.routes && GSL.campus.routes.status === 'draft'
        ? '<p>Approximate route. Follow campus signs.</p>' : '';
      return draft + '<ol class="chat-steps">' + result.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    }

    function routeOptions(ctx) {
      var opt = {};
      if (ctx.origin) { opt.from = ctx.origin; opt.source = 'chat'; }
      if (ctx.stepFree) { opt.stepFree = true; opt.stepFreeSource = 'chat'; }
      if (ctx.urgent) opt.urgent = true;
      return opt;
    }

    /**
     * "Where am I? Is the GPS working?" The map does not use the phone's
     * location: on a campus this small, GPS can't tell one building from the
     * next (school, 2026-12-07). Say so, and how to set the start instead.
     */
    function locationHelp() {
      var start = o.router.start();
      var intro = 'This map doesn&rsquo;t use your phone&rsquo;s location: phone GPS can&rsquo;t tell one building from the next. ';
      if (o.router.wordsOnly) return intro + 'Tell me where you want to go and I&rsquo;ll tell you how to find it.' + chips(SUGGEST);
      return intro + 'Tell me where you are (&ldquo;I&rsquo;m at ' + esc(A.at) + '&rdquo;) and I&rsquo;ll give directions from there. Right now routes start from ' +
        esc(the(start.name)) + '. Where would you like to go?' + chips(SUGGEST);
    }

    /** Small talk and follow-ups. Returns true when handled. */
    function conversation(intent, text) {
      var t = normalise(text);
      switch (intent) {
        case 'bye': add('bot', one(['Bye! Safe walking.', 'Take care. Bye!'])); return true;
        case 'who':
          add('bot', 'I&rsquo;m the campus map assistant. I know my way around the ' + esc(A.name) + ' campus: ' + esc(A.knows) + '.');
          return true;
        case 'ack': add('bot', one(['Great. Anything else?', 'Okay. Anything else you need?', 'Alright. Anything else?'])); return true;
        case 'no': add('bot', one(['No problem. I&rsquo;m here if you need me.', 'Alright. Just ask if you need anything.'])); return true;
        case 'yes':
          if (lastRow) { directions(lastRow); return true; }
          add('bot', 'Sure. What are you looking for?' + chips(SUGGEST)); return true;
        case 'lost':
          add('bot', 'No worries. Which building can you see, or are you next to? Tell me (&ldquo;I&rsquo;m at ' + esc(A.at) + '&rdquo;) and where you want to go, and I&rsquo;ll show you the way.'); return true;
        case 'arrived':
          if (o.router.showing()) { add('bot', one(['Great, you made it! Anything else?', 'Nice, you&rsquo;re there. Anything else?'])); return true; }
          add('bot', 'Great! Where would you like to go next?' + chips(SUGGEST)); return true;
        case 'at': {
          var spot = t.match(PATTERNS.at)[6];
          var rows = lookup(spot);
          var name = rows && rows[0].kind !== 'service' ? o.router.startAtPlace(rows[0].id, 'chat') : '';
          if (name) {
            startSaid = true;
            add('bot', 'Okay, you&rsquo;re at ' + esc(the(name)) + '. ' +
              (o.router.showing() ? 'I&rsquo;ve updated the route from there.' : 'Where would you like to go?' + chips(SUGGEST)));
            return true;
          }
          add('bot', 'Sorry, I don&rsquo;t know that spot. Which building are you next to? You can also pick where you are in <b>From</b> on the directions card.');
          return true;
        }
        case 'door':
          if (lastRow && places[lastRow.id]) {
            var to = the(places[lastRow.id].name);
            if (o.router.showing()) { add('bot', 'The dashes on the map end at the way in to ' + esc(to) + '.'); return true; }
            directions(lastRow);
            return true;
          }
          add('bot', 'Which building do you want to get into? Tell me and I&rsquo;ll show you the way in.' + chips(SUGGEST));
          return true;
      }
      return false;
    }

    /** True when the top match is close enough to trust (no loose two-typo guesses). */
    function confident(row) { return !!row && (row.weakest === undefined || row.weakest >= 1.4); }

    /**
     * Find the place in a question; null when nothing fits well enough.
     * @param {object} [opt] { includeStaff: also return staff-only places, so
     *   the walker can be told they have no access }
     */
    function lookup(text, opt) {
      var words = placeWords(text);
      if (!words) return null;
      // "from my location" / "from here" says where to start, not where to go.
      words = words.replace(/\bfrom (my location|where i am|here)\b/g, ' ').replace(/\s+/g, ' ').trim();
      if (!words) return null;
      var key = GSL.search.keyWords(words);
      if (!key.length) return null;
      var q = function (w) { return o.finder.query(w, opt).filter(confident); };
      var rows = q(words);
      if (!rows.length && key.length > 1) {
        // Drop words that match nothing on their own ("were", stray letters) and try again.
        var useful = key.filter(function (w) { return q(w).length; });
        if (useful.length) rows = q(useful.join(' '));
        // A long sentence where only a word or so matches anything is too
        // vague to guess from ("my friend said ... the big tree"): ask instead.
        if (!rows.length && key.length >= 4 && useful.length * 2 < key.length) return null;
        if (!rows.length) {
          // Still nothing together: go with the word that finds the best match on
          // its own ("... the washroom" -> washroom), longer words first on a tie.
          var best = null;
          useful.forEach(function (w) {
            var r = q(w);
            if (r.length && (!best || r[0].score > best.rows[0].score ||
                (r[0].score === best.rows[0].score && w.length > best.word.length))) best = { word: w, rows: r };
          });
          if (best) rows = best.rows;
        }
      }
      return rows.length ? rows : null;
    }

    function noMatch() {
      add('bot', FALLBACK + ' Try one of these:' + chips(A.intro));
    }

    /**
     * A staff-only place the walker asked for by name: say so in the chat.
     * Returns true when handled.
     */
    function staffOnly(text) {
      var rows = lookup(text, { includeStaff: true });
      if (!rows || rows[0].audience !== 'staff') return false;
      add('bot', 'Sorry, students don&rsquo;t have access to ' + esc(the(places[rows[0].id].name)) + '.' +
        ' I can help you find somewhere else.' + chips(SUGGEST), 'warn');
      return true;
    }

    // ---- where the walk starts

    /**
     * The start the walker named: { place, name }, { here: true } ("from here":
     * the map can't see where that is), or { unknown: text } when we can't place it.
     */
    /**
     * "Main entrance to the Dome": a start and a destination with no "from",
     * as people often say it aloud. Only when the words before "to" are
     * themselves a place to start from and ask nothing ("how", "take me").
     */
    function bareRoute(t) {
      var m = t.match(/^(.+?) (?:to|towards) (.+)$/);
      if (!m) return null;
      if (/\b(where|how|what|which|who|take|show|go|going|get|walk|lead|navigate|directions?|route|way|want|need|like|can|could|would|please|is|are|was|close|near|next|nearest|closest|far|i|me|we|you|it|back|next)\b/.test(m[1])) return null;
      var origin = resolveOrigin(m[1]);
      return origin && origin.place && lookup(m[2]) ? { origin: m[1], dest: m[2] } : null;
    }

    function resolveOrigin(words) {
      var w = words.replace(/^(the|my) /, '').trim();
      if (PATTERNS.here.test(words) || PATTERNS.here.test(w)) return { here: true };
      var rows = lookup(words, { includeStaff: true });
      if (!rows) return { unknown: words };
      var place = placeOf(rows[0]);
      var name = (o.router.startChoices().filter(function (c) { return c.place === place; })[0] || {}).name;
      return name ? { place: place, name: name } : { unknown: nameOf(rows[0]) };
    }

    /** Apply a stated start. Returns html to say about it ('' when nothing to say). */
    function useOrigin(origin, ctx) {
      if (!origin) return '';
      if (origin.here) {
        return '<p class="chat-alt">The map doesn&rsquo;t use your phone&rsquo;s location, so I&rsquo;ve started from ' + esc(the(o.router.start().name)) +
          '. Tell me where you are (&ldquo;from ' + esc(A.at) + '&rdquo;) to start there.</p>';
      }
      if (origin.unknown) {
        return '<p class="chat-alt">Sorry, I can&rsquo;t start a route from &ldquo;' + esc(origin.unknown) + '&rdquo;, so I&rsquo;ve used ' +
          esc(the(o.router.start().name)) + '.</p>';
      }
      ctx.origin = origin.place;
      startSaid = true;
      return '';
    }

    // ---- groups: washrooms and food, all shown together with distances

    function metresFrom(request, ctx) {
      var opt = ctx.origin ? { from: ctx.origin } : null;
      return o.router.measure(request, opt);
    }

    /** "Washroom": every washroom, its distance from the start, the suggested one drawn. */
    function washrooms(t, ctx) {
      if (!services.washroom) {
        add('bot', notices.washrooms ? esc(notices.washrooms.text)
          : 'The washrooms on the ' + esc(A.name) + ' campus aren&rsquo;t on this map yet. ' + esc(A.askAt) + chips(SUGGEST));
        return;
      }
      var urgent = PATTERNS.urgent.test(t);
      var result = o.router.to({ nearestOf: 'washroom', label: 'Washrooms' }, routeOptions(ctx));
      if (!result.ok) {
        if (result.stepFree) { noStepFreeWashroom(ctx); return; }
        refusal(result, { nearestOf: 'washroom', label: 'Washrooms' }); return;
      }
      routed = true;
      lastRow = null;
      if (urgent) {
        add('bot', '<b>' + esc(result.destination) + '</b>: ' + result.metres + ' m ' + fromWords(result) + '. Follow the dashes.', '',
          navigating() ? false : 'The ' + result.destination + ', ' + metresWords(result.metres) + ' ' + fromPlain(result) + '.');
        return;
      }
      add('bot', washroomList(result, ctx) + (result.arrived ? 'The ' + esc(result.destination) + ' is in the building your route starts from.'
        : 'The way to ' + esc(the(result.destination)) + ':' + stepsHtml(result)) + locationHint(result), '',
        result.arrived ? 'The ' + result.destination + ' is in the building your route starts from.'
          : routeSay(result, 'There are ' + services.washroom.points.length + ' washrooms on campus. Directions '));
    }

    /**
     * Every washroom with its distance and how to get in, all from the router
     * (the same access note the directions card shows). With Step-free on, only
     * washrooms with a confirmed step-free route are ranked.
     */
    function washroomList(result, ctx) {
      var rank = o.router.rankService('washroom', ctx.origin ? { from: ctx.origin } : {});
      return 'There are ' + rank.items.length + ' washrooms on campus. Distances ' + fromWords(result) +
        (rank.stepFree ? ' (No stairs on)' : '') + ':' +
        '<ul class="chat-list">' + rank.items.map(function (x) {
          var top = x.point.name === rank.recommended;
          return '<li>' + (top ? '<span class="chat-tag">' + rank.label + '</span> ' : '') + '<b>' + esc(x.point.name) + '</b> ' +
            (x.ok ? (x.metres ? x.metres + ' m' : 'in the same building') : '<i>' + (rank.stepFree ? 'no route confirmed free of stairs' : 'no route mapped') + '</i>') +
            (x.ok && x.note ? '<br><small>' + esc(x.note) + '</small>' : '') + '</li>';
        }).join('') + '</ul>' +
        (rank.label === 'Suggested' ? '<p class="chat-alt">The shorter walk ends up stairs or inside a teaching block, so I&rsquo;ve shown the ' + esc(rank.recommended) + '.</p>' : '');
    }

    /** Step-free on and no washroom has a confirmed step-free route: say so, and name the shortest walk overall. */
    function noStepFreeWashroom(ctx) {
      var overall = o.router.measure({ nearestOf: 'washroom', label: 'Washrooms' }, { from: ctx.origin, stepFree: false });
      add('bot', 'No washroom confirmed free of stairs from ' + esc(the(o.router.start().name)) + '.' +
        (overall.ok ? ' The shortest walk overall is to the <b>' + esc(overall.destination) + '</b> (' + overall.metres + ' m), which needs steps.' : '') +
        '<div class="chat-acts">' + button('Show the route with stairs', function () {
          var again = o.router.to({ nearestOf: 'washroom', label: 'Washrooms' }, Object.assign(routeOptions(ctx), { stepFree: false }));
          if (again.ok) { routed = true; add('bot', 'Here is the route with stairs to ' + esc(the(again.destination)) + ': <b>' + again.metres + ' m</b>.'); }
        }) + '</div>', 'warn');
    }

    /** Food: the Canteen and the Cafeteria together, shortest walk first. */
    function food(t, intent, ctx) {
      var members = (groups.food && groups.food.members) || [];
      var list = members.map(function (mem) {
        var req = mem.room ? { place: mem.place, room: mem.room } : { place: mem.place };
        var name = mem.room ? mem.room.split(',')[0] : places[mem.place].name;
        return { mem: mem, req: req, name: name, m: metresFrom(req, ctx) };
      }).sort(function (a, b) { return (a.m.ok ? a.m.metres : 1e9) - (b.m.ok ? b.m.metres : 1e9); });
      if (!list.length) return false;
      // Named one ("the canteen", "cafeteria") or, for "food"/"lunch", the nearest.
      var named = list.filter(function (x) { return (' ' + t + ' ').includes(' ' + normalise(x.name) + ' '); })[0];
      var target = named || list[0];
      var start = o.router.start();
      var fromText = ctx.origin ? 'from ' + esc(the((o.router.startChoices().filter(function (c) { return c.place === ctx.origin; })[0] || {}).name || start.name))
        : 'from ' + esc(the(start.name));
      var html = 'There are ' + list.length + ' places to eat on campus. Distances ' + fromText + ':' +
        '<ul class="chat-list">' + list.map(function (x, i) {
          return '<li>' + (i === 0 && x.m.ok ? '<span class="chat-tag">Shortest walk</span> ' : '') + '<b>' + esc(x.name) + '</b> ' +
            (x.m.ok ? x.m.metres + ' m' : '<i>no route mapped</i>') + '<br><small>' + esc(x.mem.about) + '</small>' +
            '<div class="chat-acts">' + button('Directions to ' + x.name, function () { goTo(x, ctx); }, x === target ? 'go' : '') + '</div></li>';
        }).join('') + '</ul>';
      var say = 'There are ' + list.length + ' places to eat on campus.' +
        (list[0].m.ok ? ' The shortest walk is to ' + the(list[0].name) + ', ' + metresWords(list[0].m.metres) + ' ' + fromText.replace(/<[^>]+>/g, '').replace(/&rsquo;/g, '\u2019') + '.' : '');
      if (intent === 'directions' || intent === 'howfar' || intent === 'nearest' || ctx.origin) {
        var result = o.router.to(target.req, routeOptions(ctx));
        if (result.ok) {
          routed = true;
          html += 'The route to ' + esc(the(target.name)) + ' is on the map (' + result.metres + ' m, ' + walk(result.minutes) + ').';
          say = routeSay(result, 'There are ' + list.length + ' places to eat on campus. Directions ');
        }
      }
      add('bot', html, '', say);
      return true;
    }

    /** The food places with their distances from the start, shortest walk first. */
    function foodPlaces(ctx) {
      return ((groups.food && groups.food.members) || []).map(function (mem) {
        var req = mem.room ? { place: mem.place, room: mem.room } : { place: mem.place };
        var name = mem.room ? mem.room.split(',')[0] : places[mem.place].name;
        return { mem: mem, req: req, name: name, m: metresFrom(req, ctx) };
      }).sort(function (a, b) { return (a.m.ok ? a.m.metres : 1e9) - (b.m.ok ? b.m.metres : 1e9); });
    }

    /** "How do I get to the cafeteria from the Dome": directions to that one place. */
    function namedFood(name, ctx) {
      var list = foodPlaces(ctx);
      var target = list.filter(function (x) { return normalise(x.name) === name; })[0];
      if (!target) return false;
      var closer = list.filter(function (x) { return x !== target && x.m.ok && target.m.ok && x.m.metres < target.m.metres; })[0];
      var result = o.router.to(target.req, routeOptions(ctx));
      if (sayRoomDirections(result, ctx)) return true;
      if (!result.ok) { refusal(result, target.req); return true; }
      routed = true;
      lastRow = null;
      add('bot', (result.stepFree ? '<b>Route with no stairs</b> ' : 'Directions ') + fromWords(result) + ' to ' + esc(result.spoken) + ': <b>' +
        result.metres + ' m</b>, ' + walk(result.minutes) + '.' + stepsHtml(result) +
        (closer ? '<div class="chat-acts">' + button('Or ' + the(closer.name) + ' is closer (' + closer.m.metres + ' m)', function () { goTo(closer, ctx); }) + '</div>' : '') +
        locationHint(result), '', routeSay(result));
      return true;
    }

    function goTo(x, ctx) {
      var result = o.router.to(x.req, routeOptions(ctx));
      if (sayRoomDirections(result, ctx)) return;
      if (!result.ok) { refusal(result, x.req); return; }
      routed = true;
      add('bot', 'Directions ' + fromWords(result) + ' to ' + esc(result.spoken) + ': <b>' + result.metres + ' m</b>, ' + walk(result.minutes) + '.' + stepsHtml(result), '',
        routeSay(result, 'Directions '));
    }

    // ---- emergency

    var emergencyHelp = 'Get help straight away from the people around you. For a serious emergency, contact emergency services.';
    var clinicLead = 'If it is safe to walk, follow the route to the ';

    function emergency(ctx) {
      var request = A.clinic;
      if (!request) {
        add('bot', '<b>' + emergencyHelp + '</b> This map has no clinic on the ' + esc(A.name) + ' campus. ' + esc(A.askAt), 'urgent');
        return;
      }
      var result = o.router.to(request, routeOptions(Object.assign({}, ctx, { urgent: true })));
      if (!result.ok) {
        add('bot', '<b>' + emergencyHelp + '</b> ' + esc(result.text) +
          '<div class="chat-acts">' + button('Show the route with stairs', function () {
            var again = o.router.to(request, { stepFree: false, urgent: true });
            if (again.ok) { routed = true; add('bot', emergencyText(again), 'urgent', emergencySay(again)); }
          }, 'go') + '</div>', 'urgent');
        return;
      }
      routed = true;
      add('bot', emergencyText(result), 'urgent', emergencySay(result));
    }

    function emergencySay(result) {
      return emergencyHelp + ' ' + clinicLead + A.clinic.label + '. ' +
        (navigating() ? '' : metresWords(result.metres) + ' ' + fromPlain(result) + ', ' + walkWords(result.minutes) + '.');
    }

    /** The emergency reply, written from the same route that is drawn. */
    function emergencyText(result) {
      return '<b>' + emergencyHelp + '</b> ' + clinicLead + esc(A.clinic.label) + '. ' + result.metres + ' m ' + fromWords(result) + ', ' + walk(result.minutes) + '.' +
        stepsHtml(result);
    }

    // ---- step-free

    function indoorAccessNote() {
      return 'I can&rsquo;t confirm an indoor route without stairs. ' + esc(A.askAt);
    }

    function stepFreeOnly(ctx) {
      if (o.router.wordsOnly) {
        add('bot', indoorAccessNote() + ' Which room are you looking for?' + chips(SUGGEST));
        return;
      }
      var showing = o.router.showing();
      keepStepFree = true;            // the next question ("the library") is the destination
      if (showing) {
        var r = o.router.setStepFree(true, 'chat');
        if (r && r.ok) { routed = true; add('bot', 'No stairs is on. <b>Route with no stairs</b> ' + fromWords(r) + ' to ' + esc(r.spoken) + ': <b>' + r.metres + ' m</b>, ' + walk(r.minutes) + '.'); }
        else if (r) refusal(r, showing.request);
        return;
      }
      o.router.setStepFree(true, 'chat');
      add('bot', 'No stairs is on, so I&rsquo;ll only show routes confirmed to have no stairs or steps. Where would you like to go?' + chips(SUGGEST));
    }

    // ---- opening times and contacts: say what's missing, then a next step

    function missingInfo(intent, text) {
      var rest = normalise(text).replace(PATTERNS[intent], ' ');
      var found = GSL.search.keyWords(placeWords(rest)).length ? lookup(rest) : null;
      var about = found ? found[0] : lastRow;
      var details = about && about.kind === 'place' && places[about.id][intent];
      if (details) {
        add('bot', '<b>' + esc(nameOf(about)) + '</b><p>' + esc(details) + '</p>');
        return;
      }
      var missing = intent === 'hours' ? 'opening times' : 'phone numbers or contact details';
      var helpDesk = A.helpDesk;   // a search row, or null when the campus has none
      var next = '<p>' + (helpDesk ? A.helpDeskText : esc(A.askAt)) + '</p>';
      var deskButton = function (style) { return helpDesk ? button('Directions to ' + the(nameOf(helpDesk)), function () { directions(helpDesk); }, style) : ''; };
      if (!about) {
        add('bot', 'Sorry, I don&rsquo;t have ' + missing + ' yet.' + next + '<div class="chat-acts">' + deskButton('go') + '</div>');
        return;
      }
      add('bot', 'Sorry, I don&rsquo;t have ' + missing + ' for ' + esc(the(nameOf(about))) + ' yet. ' + describe(about) + next +
        '<div class="chat-acts">' +
        (places[about.id] && (places[about.id].restricted || places[about.id].hazard) ? '' : button('Directions to ' + nameOf(about), function () { directions(about); }, 'go')) +
        (helpDesk && about.label === helpDesk.label ? '' : deskButton()) + '</div>');
    }

    // ---- the main switch

    function answer(text) {
      routed = false;
      var t = normalise(text);
      if (foreignScript(text)) return add('bot', FALLBACK + ' I can only read English for now.' + chips(SUGGEST));

      var intent = intentOf(text);
      if (intent === 'fire') {
        o.router.clear();
        return add('bot', '<b>Contact emergency services for a fire.</b> Alert the people around you and campus staff.', 'urgent');
      }
      if (intent === 'greet') {
        return add('bot', one(['Hello! What are you looking for?', 'Hi! Where would you like to go?']) +
          chips(A.intro.slice(0, 3)));
      }
      if (intent === 'thanks') return add('bot', one(['You&rsquo;re welcome!', 'Anytime.', 'Happy to help.']));

      // Step-free asked for in an earlier message was for that answer only. A
      // new question without step-free words drops it (a ticked box stays).
      var ctx = {};
      var accessAsked = PATTERNS.access.test(t);
      if (!/^(ack|yes|no|bye|who|arrived|door)$/.test(intent) && !accessAsked) {
        if (keepStepFree && o.router.stepFreeSource() === 'chat') ctx.stepFree = true;   // answering "where to?" after "wheelchair"
        else o.router.dropMessageStepFree();
        keepStepFree = false;
      }

      // Where the walk starts, when they said so ("from the Dome to the canteen").
      var parts = splitRoute(t) || bareRoute(t);
      var notes = '';
      var dest = t;
      if (parts && parts.origin) {
        notes = useOrigin(resolveOrigin(parts.origin), ctx);
        dest = normalise(parts.dest);
        if (intent === 'where' || intent === 'at') intent = 'directions';
      }

      if (intent === 'emergency') {
        if (accessAsked) ctx.stepFree = true;
        return emergency(ctx);
      }

      if (PATTERNS.offTopic.test(t) && !lookup(t.replace(PATTERNS.offTopic, ' '))) return noMatch();

      // Step-free words: switch it on and answer about the route, keeping both ends.
      if (accessAsked) {
        ctx.stepFree = true;
        if (!o.router.showing()) o.router.setStepFree(true, 'chat');    // before any distances are measured
        dest = dest.replace(PATTERNS.access, ' ').replace(/\b(user|users|access|accessible|route|path|way|friendly|without|no|with|using|use|i use|i'?m in|in a|a|i have|i need)\b/g, ' ').replace(/\s+/g, ' ').trim();
        if (!GSL.search.keyWords(placeWords(dest)).length) {
          if (ctx.origin) o.router.startAtPlace(ctx.origin, 'chat');
          return stepFreeOnly(ctx);
        }
        if (intent === 'where') intent = 'directions';
      }

      if (conversation(intent, text)) return;
      if (intent === 'help') {
        return add('bot', 'I know the ' + esc(A.knows) + ' on the ' + esc(A.name) + ' campus. You can ask:' +
          '<ul><li>where something is (&ldquo;where is ' + esc(A.where) + '?&rdquo;)</li>' +
          (o.router.wordsOnly ? '<li>how to find a room (&ldquo;how do I get to ' + esc(A.to) + '?&rdquo;)</li>'
            : '<li>for directions (&ldquo;from ' + esc(A.from) + ' to ' + esc(A.to) + '&rdquo;)</li>' +
              '<li>how far it is (&ldquo;how far is ' + esc(A.to) + '?&rdquo;)</li>') +
          (services.washroom || notices.washrooms ? '<li>where the washrooms are</li>' : '') +
          (groups.food ? '<li>where to eat</li>' : '') +
          (o.router.wordsOnly ? '' : '<li>for a route with no stairs (&ldquo;wheelchair route to ' + esc(A.to) + '&rdquo;)</li>' +
            '<li>to start from a building you name (&ldquo;I&rsquo;m at ' + esc(A.from) + '&rdquo;)</li>') + '</ul>');
      }
      if (intent === 'whereami') return add('bot', locationHelp());
      if (intent === 'contact' || intent === 'hours') return missingInfo(intent, dest);

      // "Washroom" / "toilet" compares them all; a named one ("East Wing Washroom") goes straight there.
      if (PATTERNS.washroom.test(dest) && !/\b(east|west|main) (wing )?(washroom|toilet)/.test(dest)) return washrooms(t, ctx);
      // "canteen" / "cafeteria" by name in a route question: straight there.
      // The list of places to eat is for "food", "eat", "lunch", "hungry"...
      // The fullest name wins: "Canteen 2" before "Canteen".
      var foodNames = ((groups.food && groups.food.members) || []).map(function (mem) {
        return normalise(mem.room ? mem.room.split(',')[0] : places[mem.place].name);
      }).sort(function (a, b) { return b.length - a.length; });
      var namedPlace = foodNames.filter(function (n) { return (' ' + dest + ' ').indexOf(' ' + n + ' ') >= 0; })[0] ||
        (dest.match(/\b(canteen|cafeteria)\b/) || [])[1];
      var routeAsk = /^(directions|howfar|nearest)$/.test(intent) || ctx.origin || ctx.stepFree;
      if (namedPlace && routeAsk && namedFood(namedPlace, ctx)) return;
      if (PATTERNS.food.test(dest) && !namedPlace && food(dest, intent, ctx)) return;

      if (!GSL.search.keyWords(placeWords(dest).replace(/\b(it|there|that|this)\b/g, ' ')).length) {
        // "how far is it?" / "take me there": the place we were just talking about.
        if (lastRow && /\b(it|there|that|this)\b/.test(dest)) {
          if (intent === 'where') return add('bot', describe(lastRow) + mapButtons(lastRow));
          return directions(lastRow, Object.assign(ctx, { extra: notes }));
        }
        if (ctx.origin) {
          // Only a start ("from the Dome"): use it for the route on screen, or ask where to.
          var name = o.router.startAtPlace(ctx.origin, 'chat');
          var r = o.router.showing() ? o.router.setStepFree(o.router.stepFree(), o.router.stepFreeSource()) : null;
          if (r && r.ok) { routed = true; return add('bot', 'Okay, starting from ' + esc(the(name)) + '. ' + esc(cap(r.spoken)) + ' is <b>' + r.metres + ' m</b> from there.'); }
          return add('bot', 'Okay, starting from ' + esc(the(name)) + '. Where would you like to go?' + chips(SUGGEST));
        }
        // "I want to visit the" (often a voice question cut off): ask, don't guess.
        return add('bot', 'Sure, which place? For example:' + chips(SUGGEST));
      }

      if (staffOnly(dest)) return;
      var rows = lookup(dest);
      if (!rows) return noMatch();
      var top = rows[0];

      if (intent === 'nearest' && !top.svc) intent = 'directions';
      // A hazard is never a destination.
      if (places[top.id] && places[top.id].hazard && top.kind === 'place') {
        return add('bot', describe(top) + mapButtons(top), 'warn');
      }
      // "the clinic" / a service point: the way there.
      if (top.svc && top.svc.key.indexOf('nearest:') === 0) return washrooms(t, ctx);
      if (intent === 'directions' || intent === 'howfar' || intent === 'nearest') return directions(top, Object.assign(ctx, { extra: notes }));

      // "where is ..."
      var others = rows.slice(1, 4).filter(function (r) {
        return r.score >= top.score - 8 && r.label.split(',')[0] !== nameOf(top) && !r.hazard && r.audience !== 'staff';
      });
      add('bot', describe(top) + mapButtons(top) + notes +
        (others.length ? '<p class="chat-alt">Or did you mean:</p>' + '<div class="chat-chips">' + others.map(function (r) {
          return button(r.label.split(',')[0] + (r.sub && r.kind !== 'service' ? ' (' + r.sub + ')' : ''), function () {
            add('bot', describe(r) + mapButtons(r));
          }, 'chip');
        }).join('') + '</div>' : ''));
    }

    /** Tell the page what just happened (the layout keeps the route in view). */
    function note(route) {
      var last = log.lastElementChild;
      if (o.onAnswer) o.onAnswer({ route: !!route, text: last ? spokenText(last).trim() : '', urgent: !!(last && last.classList.contains('urgent')) });
    }

    function ask(text, spoken) {
      text = String(text || '').trim().slice(0, 200);
      if (!text) return;
      // A new question (typed and sent with Enter, too) cuts off whatever is still
      // being read: the answer to what was just asked is heard straight away.
      voice.quiet();
      add('me', esc(text));
      voiceTurn = !!spoken;
      try { answer(text); } finally { voiceTurn = false; }
      note(routed);
    }

    // ---- voice: ask by speaking, hear the answers

    var VOICE_TROUBLE = {
      'not-allowed': 'Microphone permission was denied. Tap the microphone to try again. If your phone or browser has blocked access, reset the permission for this site or type your question.',
      'service-not-allowed': 'Speech recognition is unavailable in this browser. Please type your question.',
      'audio-capture': 'I couldn&rsquo;t find a microphone. Please type your question.',
      'microphone-unavailable': 'I couldn&rsquo;t use the microphone. Try again or type your question.',
      'no-speech': 'I didn&rsquo;t hear anything. Tap the microphone and try again.',
      'network': 'Voice needs an internet connection. Please type your question.',
      'offline': 'Voice needs an internet connection. Please type your question.'
    };

    function setListening(on, waiting) {
      micBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      micBtn.classList.toggle('on', on);
      micBtn.setAttribute('aria-label', on ? 'Stop listening' : 'Ask by voice');
      input.placeholder = on ? (waiting ? 'Waiting for microphone…' : 'Listening…') : 'e.g. ' + A.intro[0];
    }

    if (micBtn && voice.canListen) {
      micBtn.hidden = false;
      micBtn.addEventListener('click', function () {
        if (listening) { listening.stop(); return; }
        setListening(true, true);
        input.value = '';
        listening = voice.listen({
          onStart: function () { setListening(true); },
          onInterim: function (text) { input.value = text; },
          onFinal: function (text) { input.value = ''; ask(text, true); },
          onEnd: function () { listening = null; setListening(false); },
          onError: function (code) {
            listening = null; setListening(false);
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
    if (voiceStatus) {
      document.addEventListener('gsl-voice-status', function (event) {
        voiceStatus.textContent = event.detail;
        voiceStatus.hidden = !event.detail;
      });
    }

    // ---- opening, closing, typing

    /** True when the panel is docked in the page rather than floating over it (it floats in this layout). */
    function wide() { return getComputedStyle(panel).position !== 'fixed'; }

    /** 'open' (the whole sheet), 'min' (one-line bar) or 'closed' (just the Ask button). */
    function setState(next, restoreFocus) {
      state = next;
      panel.hidden = next === 'closed';
      panel.classList.toggle('min', next === 'min');
      o.launcher.hidden = next !== 'closed';
      o.launcher.setAttribute('aria-expanded', next === 'open' ? 'true' : 'false');
      minBtn.setAttribute('aria-label', next === 'min' ? 'Show the whole conversation' : 'Make the assistant smaller');
      minBtn.title = next === 'min' ? 'Show more' : 'Make smaller';
      document.body.classList.toggle('chat-open', next === 'open');
      document.body.classList.toggle('chat-bar', next === 'min');
      if (release && next !== 'open') {
        var r = release; release = null;
        r(restoreFocus === false ? false : next === 'min' ? peek : o.launcher);
      }
      if (next === 'open' && !wide() && !release) release = trap(panel, input);
      if (o.onState) {
        try { o.onState(next); } catch (e) { if (window.console) console.error(e); }
      }
    }

    /**
     * Trap focus in the open sheet. Uses GSL.map.trapFocus, with a small local
     * fallback, so a missing or out-of-date helper can never stop the chat opening.
     */
    function trap(el, first) {
      try {
        if (GSL.map && typeof GSL.map.trapFocus === 'function') return GSL.map.trapFocus(el, first);
      } catch (e) { /* fall through to the local trap */ }
      var before = document.activeElement;
      function onKey(event) {
        if (event.key !== 'Tab') return;
        var list = Array.prototype.filter.call(el.querySelectorAll('button,input,select,a[href],summary'), function (n) { return n.offsetParent !== null; });
        if (!list.length) return;
        var a = list[0], z = list[list.length - 1];
        if (event.shiftKey && document.activeElement === a) { event.preventDefault(); z.focus(); }
        else if (!event.shiftKey && document.activeElement === z) { event.preventDefault(); a.focus(); }
      }
      document.addEventListener('keydown', onKey, true);
      if (first) first.focus({ preventScroll: true });
      return function (to) {
        document.removeEventListener('keydown', onKey, true);
        if (to === false) return;
        var back = to || before;
        if (back && back.focus && document.contains(back)) back.focus({ preventScroll: true });
      };
    }

    function minimize() { if (state === 'open') setState('min'); }

    function greet() {
      var greeting = 'Hi! I can help you find your way around the ' + A.name + ' campus. What are you looking for?';
      add('bot', esc(greeting) + chips(A.intro) +
        (voice.canListen ? '<p class="chat-note">Your browser&rsquo;s speech service processes spoken questions.</p>' : ''), '', greeting);
    }

    /**
     * Show the sheet. The panel and the greeting come first; focus handling and
     * the page's layout hooks are extras, so a failure in them is logged and
     * never leaves an empty chat.
     */
    function open() {
      panel.hidden = false;
      o.launcher.hidden = true;
      if (!log.children.length) greet();
      try { setState('open'); } catch (e) { if (window.console) console.error(e); }
      try { input.focus({ preventScroll: true }); } catch (e) { /* not focusable yet */ }
    }

    function close(restoreFocus) {
      if (listening) {
        listening.cancel();
        input.value = '';
      }
      voice.quiet();
      setState('closed', restoreFocus);
      if (restoreFocus !== false) o.launcher.focus({ preventScroll: true });
    }

    o.launcher.addEventListener('click', function () { if (state === 'closed') open(); else close(); });
    panel.querySelector('.chat-close').addEventListener('click', close);
    minBtn.addEventListener('click', function () { if (state === 'min') open(); else minimize(); });
    peek.addEventListener('click', open);
    panel.addEventListener('keydown', function (event) {
      if (event.key === 'Escape') { event.stopPropagation(); close(); }
    });
    // A page kept for Back navigation should come back with Ask closed too.
    window.addEventListener('pagehide', function () {
      if (state !== 'closed') close(false);
      else voice.quiet();
    });
    window.addEventListener('resize', function () {
      // Moving between docked (wide) and overlay (narrow): trap focus only where it overlays.
      if (state !== 'open') return;
      if (wide() && release) { var r = release; release = null; r(document.activeElement); }
      else if (!wide() && !release) release = GSL.map.trapFocus(panel, document.activeElement);
    });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var text = input.value;
      input.value = '';
      ask(text);
    });
    log.addEventListener('click', function (event) {
      var b = event.target.closest('[data-act]');
      if (!b || !actions[+b.dataset.act]) return;
      routed = false;
      actions[+b.dataset.act]();
      note(routed);
    });

    return { open: open, close: close, minimize: minimize, ask: ask, state: function () { return state; } };
  }

  GSL.chat = { init: init, _intentOf: intentOf, _placeWords: placeWords, _patterns: PATTERNS, _splitRoute: splitRoute };
}(window.GSL));
