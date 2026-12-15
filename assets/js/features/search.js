/**
 * search.js — finds places for what a student types.
 *
 *   var finder = GSL.search.create(GSL.campus);
 *   finder.idle()        -> every building, for an empty box
 *   finder.query('pay fees')  -> ranked rows
 *
 * A row is { id, label, sub, kind, svc, score, weakest }:
 *   kind 'place'    a building           (label = name, sub = null)
 *   kind 'room'     a listing inside one (label = listing, sub = building name)
 *   kind 'service'  a clinic/washroom point (svc = {service, key}, sub = "in <building>");
 *                   key 'nearest:<service>' stands for the closest point of that service
 *
 * Ranking, best first: a student phrase from `ask`, then a name or listing,
 * then an everyday-name alias from `also`. Typos are tolerated (one slip in a
 * 4-6 letter word, two in a longer one) and the last word may still be
 * half-typed.
 *
 * Every row comes from the campus data, so a match can only ever be a place
 * that exists. There is no free-text answer anywhere in here.
 *
 * Staff-only places (`audience: 'staff'`) are left out of idle() and query()
 * unless the caller passes { includeStaff: true } (the assistant does, so it
 * can say "Students don't have access" instead of "I don't know").
 * Rows also carry `audience` and `hazard` so the list can style them.
 */
(function (GSL) {
  'use strict';

  /** Lower-case, strip accents and punctuation, drop a trailing plural s. */
  function norm(text) {
    return String(text).toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  // Filler in a question ("where is the library?") that says nothing about the place.
  var FILLER = ['where', 'is', 'are', 'the', 'a', 'an', 'to', 'do', 'i', 'can', 'find', 'how', 'get',
    'go', 'my', 'me', 'for', 'in', 'at', 'of', 'which', 'what', 'near', 'nearest', 'please', 'want', 'need',
    // common phone misspellings of the same filler
    'were', 'wher', 'whr', 'wat', 'whats', 'wats', 'pls', 'plz', 'u', 'any', 'there',
    // everyday conversation around the place ("no, I want to visit the ...")
    'no', 'not', 'yes', 'yeah', 'ok', 'okay', 'oh', 'sorry', 'actually', 'im', 'id', 'like', 'would', 'wanna',
    'visit', 'see', 'show', 'look', 'looking', 'search', 'locate', 'take', 'bring', 'going', 'goes', 'now',
    'just', 'then', 'also', 'and', 'or', 'it', 'this', 'that', 'with', 'from', 'here', 'you', 'your', 'we',
    'us', 'our', 'use', 'should', 'will', 'have', 'ha', 'got', 'tell', 'know', 'about', 'place', 'somewhere',
    'some', 'one', 'on', 'campus', 'please', 'kindly', 'help', 'mean', 'meant', 'instead', 'again', 'way'];

  function splitWords(text) {
    // "IT office" / "IT help": here "it" is a word that matters, not filler.
    return norm(text).replace(/\bit (office|help|support|department|unit|desk|services?)\b/g, 'dti $1').split(' ').filter(Boolean).map(function (w) {
      return w.length > 3 && w.slice(-1) === 's' && w.slice(-2) !== 'ss' ? w.slice(0, -1) : w;
    });
  }

  /** The words that say something about the place (may be empty). */
  function keyWords(text) {
    return splitWords(text).filter(function (w) { return FILLER.indexOf(w) < 0; });
  }

  function words(text) {
    var all = splitWords(text);
    var kept = all.filter(function (w) { return FILLER.indexOf(w) < 0; });
    return kept.length ? kept : all;     // never reduce a phrase to nothing
  }

  /** Edit distance, giving up early once it passes `limit`. */
  function distance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur[0] = i;
      var rowMin = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < rowMin) rowMin = cur[j];
      }
      if (rowMin > limit) return limit + 1;
      var swap = prev; prev = cur; cur = swap;
    }
    return prev[b.length];
  }

  function allowedSlips(word) { return word.length < 4 ? 0 : word.length < 7 ? 1 : 2; }

  /**
   * How well one typed word matches a candidate's words.
   * 3 exact, 2 starts-with (needs 2+ letters), about 1 for a typo (1.4 if one slip), 0 no match.
   */
  function wordScore(typed, candidateWords, isLast) {
    var best = 0;
    for (var i = 0; i < candidateWords.length; i++) {
      var c = candidateWords[i];
      if (c === typed) return 3;
      if (typed.length >= 2 && c.indexOf(typed) === 0 && (isLast || typed.length >= 3)) best = Math.max(best, 2);
      else if (best < 1.4) {
        var slips = distance(typed, c, allowedSlips(typed));
        if (slips <= allowedSlips(typed)) best = Math.max(best, slips <= 1 ? 1.4 : 1);   // closer typo ranks higher
      }
    }
    return best;
  }

  /**
   * Score a typed phrase against a candidate phrase, 0 (none) to 100.
   * `weakest` is the worst single-word match (3 exact, 2 starts-with, 1.4 one
   * typo, 1 two typos): callers use it to judge how sure the match is.
   */
  function phraseMatch(typedWords, candidateText) {
    var cw = words(candidateText);
    if (!typedWords.length || !cw.length) return { score: 0, weakest: 0 };
    var sum = 0, weakest = 3;
    for (var i = 0; i < typedWords.length; i++) {
      var s = wordScore(typedWords[i], cw, i === typedWords.length - 1);
      if (!s) return { score: 0, weakest: 0 };   // every typed word has to land somewhere
      sum += s;
      weakest = Math.min(weakest, s);
    }
    var average = sum / typedWords.length;       // 1..3
    var whole = typedWords.join(' ') === cw.join(' ');
    return { score: whole ? 100 : Math.round(30 + average * 18 + (typedWords.length === cw.length ? 6 : 0)), weakest: weakest };
  }
  function phraseScore(typedWords, candidateText) { return phraseMatch(typedWords, candidateText).score; }

  function create(campus) {
    var places = campus.places;
    var services = campus.services || {};
    var ask = campus.ask || [];

    var servicePoints = [];
    Object.keys(services).forEach(function (service) {
      services[service].points.forEach(function (point) {
        servicePoints.push({ service: service, point: point });
      });
    });

    function audienceOf(id) { return places[id].audience || 'public'; }
    function placeRow(id, score) {
      return { id: id, label: places[id].name, sub: null, kind: 'place', score: score,
        audience: audienceOf(id), hazard: !!places[id].hazard };
    }
    function roomRow(id, room, score) {
      return { id: id, label: room, sub: places[id].name, kind: 'room', score: score, audience: audienceOf(id) };
    }
    function serviceRow(entry, score) {
      return {
        id: entry.point.parent, label: entry.point.name,
        sub: 'in ' + places[entry.point.parent].name,
        kind: 'service', svc: { service: entry.service, key: entry.point.key }, score: score
      };
    }
    function keyOf(row) { return row.kind + '|' + (row.svc ? row.svc.key : row.id + '|' + (row.sub ? row.label : '')); }

    /** Every searchable row with the phrases that should find it. */
    var candidates = [];
    Object.keys(places).forEach(function (id) {
      var place = places[id];
      // Class venues ("Pre-Bar class", "room LS221") find the place they are held in.
      var classes = (place.classes || []).map(function (c) { return [c.what, c.room].filter(Boolean).join(' '); });
      candidates.push({ row: placeRow(id, 0), names: [place.name], aliases: (place.also || []).concat(classes) });
      (place.rooms || []).forEach(function (room) {
        candidates.push({ row: roomRow(id, room, 0), names: [room], aliases: [] });
      });
    });
    servicePoints.forEach(function (entry) {
      candidates.push({ row: serviceRow(entry, 0), names: [entry.point.name], aliases: [services[entry.service].name] });
    });

    /** Rows an `ask` line points at; a service line fans out to every point. */
    function askRows(line) {
      if (line.service) {
        return servicePoints.filter(function (e) { return e.service === line.service; })
          .map(function (e) { return { row: serviceRow(e, 0), lead: e.point.key === line.point }; });
      }
      if (!places[line.place]) return [];
      var rows = [{ row: line.room ? roomRow(line.place, line.room, 0) : placeRow(line.place, 0), lead: true }];
      return rows;
    }

    /** "All washrooms": one result that stands for every point of a service. */
    function nearestRow(line) {
      var lead = servicePoints.filter(function (e) { return e.point.key === line.point; })[0] || servicePoints[0];
      return {
        id: lead.point.parent, label: line.nearest, sub: 'every one on campus, with directions', kind: 'service',
        svc: { service: line.service, key: 'nearest:' + line.service, label: line.nearest }, score: 0
      };
    }

    function visible(rows, opts) {
      return opts && opts.includeStaff ? rows : rows.filter(function (r) { return r.audience !== 'staff'; });
    }

    function idle(opts) {
      return visible(Object.keys(places).map(function (id) { return placeRow(id, 0); }), opts);
    }

    function query(text, opts) {
      var typed = words(text);
      if (!typed.length) return idle(opts);
      var found = {};

      function keep(row, score, weakest) {
        var k = keyOf(row);
        if (!found[k] || found[k].score < score) { row.score = score; row.weakest = weakest; found[k] = row; }
      }
      function bestOf(list) {
        var best = { score: 0, weakest: 0 };
        list.forEach(function (phrase) {
          var m = phraseMatch(typed, phrase);
          if (m.score > best.score) best = m;
        });
        return best;
      }

      // 1. what students say
      ask.forEach(function (line) {
        var best = bestOf(line.say);
        if (!best.score) return;
        // A phrase matched only through a typo ("doom" is one letter from "reading room")
        // doesn't outrank a place matched exactly (the Dome's "Doom"): it competes
        // like an everyday name instead.
        var typo = best.weakest < 2;
        askRows(line).forEach(function (entry) {
          keep(entry.row, typo ? 32 + Math.round(best.score / 4) : 100 + Math.round(best.score / 10) + (entry.lead ? 1 : 0), best.weakest);
        });
        if (line.nearest) keep(nearestRow(line), typo ? 33 + Math.round(best.score / 4) : 112 + Math.round(best.score / 100), best.weakest);
      });

      // 2. names and listings, then 3. everyday names
      // A name matched only through a typo competes with everyday names, so an
      // exact everyday name wins ("doom": the Dome, not "Reading Room").
      candidates.forEach(function (c) {
        var name = bestOf(c.names), alias = bestOf(c.aliases);
        var byName = name.score ? (name.weakest < 2 ? 31 : 60) + Math.round(name.score / 4) : 0;
        var byAlias = alias.score ? 30 + Math.round(alias.score / 4) : 0;
        if (byName && byName >= byAlias) keep(c.row, byName, name.weakest);
        else if (byAlias) keep(c.row, byAlias, alias.weakest);
      });

      return visible(Object.keys(found).map(function (k) { return found[k]; }), opts)
        .sort(function (a, b) { return b.score - a.score || a.label.length - b.label.length || a.label.localeCompare(b.label); })
        .slice(0, 12);
    }

    return { query: query, idle: idle };
  }

  /**
   * A listing's position words read as a phrase: "right" -> "on the right",
   * "centre" -> "in the centre", "top section" -> "in the top section".
   */
  function placeDetail(detail) {
    var d = String(detail || '').trim();
    if (/^(left|right)$/i.test(d)) return 'on the ' + d.toLowerCase();
    if (/^(centre|center|middle)$/i.test(d)) return 'in the centre';
    if (/^(west|east|north|south) (end|section)\b/i.test(d)) return 'at the ' + d.charAt(0).toLowerCase() + d.slice(1);
    if (/^centre of/i.test(d)) return 'in the ' + d.toLowerCase();
    if (/section$/i.test(d)) return 'in the ' + d.toLowerCase();
    if (/^(ground|first|second|third|upper|top) floor/i.test(d)) return 'on the ' + d.charAt(0).toLowerCase() + d.slice(1);
    return d;
  }

  GSL.search = { create: create, placeDetail: placeDetail, keyWords: keyWords, _norm: norm, _distance: distance };
}(window.GSL));
