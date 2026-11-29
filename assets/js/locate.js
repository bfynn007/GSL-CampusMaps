/**
 * locate.js — "you are here" for a campus map: a blue dot, an accuracy ring,
 * and a plain-words status line.
 *
 * Needs GSL.geo (makola.geo.js: lat/lon <-> plan coordinates) and
 * GSL.campus (places with polygon `shape`s). Nothing here is Makola-specific,
 * so another campus only needs its own geo file.
 *
 * Rules the status line follows:
 *   - Off the traced compound outline  -> "You're not on campus".
 *   - "You're in X" only when the WHOLE accuracy circle sits inside X's
 *     footprint. If the circle merely touches it, it says "Near X".
 *   - A weak fix (accuracy worse than WEAK_FIX_M) is shown but not named.
 *
 * Testing without being on site: add ?fake=LAT,LON or ?fake=LAT,LON,ACCURACY
 * to the page address, e.g. ?fake=5.5466725,-0.2057953,5
 *
 * Position never leaves the device; nothing is sent or stored.
 */
(function (GSL) {
  'use strict';

  var WEAK_FIX_M = 40;                 // beyond this the dot is a guess
  var MAPS_URL = 'https://www.google.com/maps?q=Ghana+School+of+Law,+Makola,+Accra';

  // ---- geometry (all in plan pixels) ----------------------------------------

  /** Parse a polygon string "x,y x,y ..." into [[x,y], ...]. */
  function parsePolygon(text) {
    return text.trim().split(/\s+/).map(function (pair) {
      var xy = pair.split(',');
      return [parseFloat(xy[0]), parseFloat(xy[1])];
    });
  }

  function pointInPolygon(x, y, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** Shortest distance from a point to the polygon's edge. */
  function edgeDistance(x, y, poly) {
    var best = Infinity;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var ax = poly[j][0], ay = poly[j][1], bx = poly[i][0], by = poly[i][1];
      var dx = bx - ax, dy = by - ay;
      var t = dx || dy ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))) : 0;
      best = Math.min(best, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
    }
    return best;
  }

  /** Plan pixels per metre at a spot, measured through the geo model itself. */
  function pixelsPerMetre(lat, lon) {
    var here = GSL.geo.toPlan(lat, lon);
    var north = GSL.geo.toPlan(lat + 1 / 111320, lon);
    var east = GSL.geo.toPlan(lat, lon + 1 / (111320 * Math.cos(lat * Math.PI / 180)));
    return (Math.hypot(north[0] - here[0], north[1] - here[1]) +
            Math.hypot(east[0] - here[0], east[1] - here[1])) / 2;
  }

  /**
   * Which building the position is in, given the accuracy circle.
   * @returns {{id:string, certain:boolean}|null} certain = whole circle inside
   */
  function locateBuilding(places, x, y, radiusPx) {
    var near = null;
    for (var id in places) {
      var poly = places[id].poly;
      if (!pointInPolygon(x, y, poly)) continue;
      if (edgeDistance(x, y, poly) >= radiusPx) return { id: id, certain: true };
      near = near || { id: id, certain: false };
    }
    return near;
  }

  // ---- the controller -------------------------------------------------------

  /**
   * @param {object} o
   * @param {HTMLElement} o.layer   the element that holds the plan (percent-positioned)
   * @param {HTMLButtonElement} o.button
   * @param {HTMLElement} o.status  a role="status" line for messages
   * @param {function} [o.onFix]    called with {x, y, accuracyM, building} on each fix
   */
  function init(o) {
    var plan = GSL.campus.plan;
    var places = {};
    Object.keys(GSL.campus.places).forEach(function (id) {
      places[id] = { name: GSL.campus.places[id].name, poly: parsePolygon(GSL.campus.places[id].shape) };
    });

    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'you-ring');
    svg.setAttribute('viewBox', '0 0 ' + plan.width + ' ' + plan.height);
    svg.setAttribute('aria-hidden', 'true');
    var ring = document.createElementNS(NS, 'circle');
    svg.appendChild(ring);
    var dot = document.createElement('div');
    dot.className = 'you-dot';
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', 'Your position');
    svg.style.display = dot.style.display = 'none';
    o.layer.appendChild(svg);
    o.layer.appendChild(dot);

    var fake = new URLSearchParams(location.search).get('fake');
    var watchId = null;
    var active = false;
    var last = null;       // latest position: {x, y, accuracyM}, or null when there is no fix

    var lastText = '';
    // Where things stand, for the assistant to explain in words:
    // off | finding | blocked | unsupported | no-fix | lost-signal | off-campus | weak | in | near | on-campus
    var state = { status: 'off', place: '', accuracyM: null };
    function setState(status, place, accuracyM) { state = { status: status, place: place || '', accuracyM: accuracyM == null ? null : Math.round(accuracyM) }; }
    /**
     * The status line, and the button's look to match: 'busy' while finding,
     * 'ok' once placed on campus, 'trouble' when blocked or off campus.
     */
    function say(html, tone) {
      o.status.innerHTML = html; o.status.hidden = !html;
      o.status.className = 'loc-status' + (tone ? ' ' + tone : '');
      o.button.classList.toggle('busy', tone === 'busy');
      o.button.classList.toggle('trouble', tone === 'trouble');
      o.button.setAttribute('aria-busy', tone === 'busy' ? 'true' : 'false');
      lastText = o.status.textContent;
    }
    function hideDot() { svg.style.display = dot.style.display = 'none'; }

    function onPosition(lat, lon, accuracyM) {
      if (!GSL.geo.inCompound(lat, lon)) {
        last = null;
        hideDot();
        setState('off-campus', '', accuracyM);
        say('You&rsquo;re not on campus. <a href="' + MAPS_URL + '" target="_blank" rel="noopener">Open Google Maps</a>', 'trouble');
        return;
      }
      var xy = GSL.geo.toPlan(lat, lon);
      var radius = accuracyM * pixelsPerMetre(lat, lon);

      dot.style.left = xy[0] / plan.width * 100 + '%';
      dot.style.top = xy[1] / plan.height * 100 + '%';
      ring.setAttribute('cx', xy[0]);
      ring.setAttribute('cy', xy[1]);
      ring.setAttribute('r', radius);
      svg.style.display = dot.style.display = '';

      last = { x: xy[0], y: xy[1], accuracyM: accuracyM };

      var weak = accuracyM > WEAK_FIX_M;
      var hit = weak ? null : locateBuilding(places, xy[0], xy[1], radius);
      if (weak) { setState('weak', '', accuracyM); say('Location on, but rough right now (about ' + Math.round(accuracyM) + ' m). Step into the open for a better fix.', 'ok'); }
      else if (hit && hit.certain) { setState('in', places[hit.id].name, accuracyM); say('Location on: you&rsquo;re in <b>' + places[hit.id].name + '</b>', 'ok'); }
      else if (hit) { setState('near', places[hit.id].name, accuracyM); say('Location on: near <b>' + places[hit.id].name + '</b>', 'ok'); }
      else { setState('on-campus', '', accuracyM); say('Location on: you&rsquo;re on campus', 'ok'); }

      if (o.onFix) o.onFix({ x: xy[0], y: xy[1], accuracyM: accuracyM, building: hit });
    }

    /**
     * Only a refusal ends tracking. A timeout or a brief loss of signal (walking
     * into a building) is routine: the browser keeps trying, so the last dot
     * stays up and the line says what is going on.
     */
    function onError(err) {
      if (err.code === 1) {
        stop();
        setState('blocked');
        say('Permission blocked. Enable location for this site in your browser settings, then tap My location again.', 'trouble');
      } else if (last) {
        setState('lost-signal', state.place, last.accuracyM);
        say('Lost the signal for a moment. Showing where you were last seen&hellip;', 'busy');
      } else {
        setState('no-fix');
        say('Can&rsquo;t find you yet. Check that location is switched on for your device, or step into the open&hellip;', 'busy');
      }
    }

    function start() {
      active = true;
      o.button.setAttribute('aria-pressed', 'true');
      setState('finding');
      say('Finding you&hellip;', 'busy');
      if (fake) {
        var p = fake.split(',').map(parseFloat);
        onPosition(p[0], p[1], p[2] || 10);
        return;
      }
      if (!navigator.geolocation) {
        stop();
        setState('unsupported');
        say('This browser can&rsquo;t share your location.', 'trouble');
        return;
      }
      watchId = navigator.geolocation.watchPosition(function (pos) {
        onPosition(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy);
      }, onError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    }

    function stop() {
      active = false;
      o.button.setAttribute('aria-pressed', 'false');
      if (watchId != null) navigator.geolocation.clearWatch(watchId);
      watchId = null;
      last = null;
      hideDot();
    }

    o.button.addEventListener('click', function () {
      if (active) { stop(); setState('off'); say(''); } else start();
    });

    // Save battery: stop listening while the tab is hidden, resume on return.
    document.addEventListener('visibilitychange', function () {
      if (!active || fake) return;
      if (document.hidden) {
        if (watchId != null) navigator.geolocation.clearWatch(watchId);
        watchId = null;
      } else if (watchId == null) {
        start();
      }
    });

    /** What the status line says right now, in plain text, for the assistant. */
    function describe() { return { active: active, text: lastText.replace(/\s*Open Google Maps$/, '') }; }

    return {
      start: start, stop: stop, describe: describe, position: function () { return last; },
      /** { status, place, accuracyM, mapsUrl } — see `state` above. */
      status: function () { return { status: state.status, place: state.place, accuracyM: state.accuracyM, mapsUrl: MAPS_URL }; }
    };
  }

  GSL.locate = { init: init, _pointInPolygon: pointInPolygon, _edgeDistance: edgeDistance };
}(window.GSL));
