/**
 * makola-map.js — the Makola campus map.
 *
 * Makola is the fully surveyed campus: every building has a traced footprint,
 * the dropdown searches rooms as well as buildings, and the clinic and
 * washrooms each get their own overlay layer.
 *
 * Requires icons.js, map-core.js and data/makola.js.
 */
(function (GSL) {
  'use strict';

  var map = GSL.map;
  var esc = map.esc;

  /** An icon's markup, or '' if this icon set doesn't have it (never "undefined"). */
  function icon(name) { return (GSL.icons && typeof GSL.icons[name] === 'string') ? GSL.icons[name] : ''; }
  /** A value as text for a template: '' for undefined or null, never the words. */
  function txt(value) { return value === undefined || value === null ? '' : String(value); }
  var PLACES = GSL.campus.places;
  var SERVICES = GSL.campus.services;
  var PLAN = GSL.campus.plan;

  var canvas = document.getElementById('canvas');
  var shapes = document.getElementById('shapes');
  var pins = document.getElementById('pins');
  var svcpins = document.getElementById('svcpins');
  var info = document.getElementById('info');
  var list = document.getElementById('list');
  var badge = document.getElementById('badge');
  var search = document.getElementById('q');

  /** The button on every details card that starts directions. */
  var DIR_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 11l18-8-8 18-2-8-8-2z"/></svg>';
  var DIR_BTN = '<button type="button" class="dir-btn">' + DIR_ICON + 'Directions</button>';

  var shapeOf = function (id) { return shapes.querySelector('[data-id="' + id + '"]'); };
  // Deliberately document-wide: this also finds pointers in the service layer.
  var pinOf = function (id) { return document.querySelector('.pin[data-id="' + id + '"]'); };

  /** A plan coordinate as a percentage of the plan's own coordinate space. */
  function toPercent(point) {
    return { x: point[0] / PLAN.width * 100, y: point[1] / PLAN.height * 100 };
  }

  // ---- map layers -----------------------------------------------------------

  shapes.innerHTML =
    Object.entries(PLACES).map(function (entry) {
      return '<polygon class="shape" data-id="' + esc(entry[0]) + '" points="' + entry[1].shape + '"/>';
    }).join('') +
    // A service unit that occupies part of a building gets its own outline on top.
    Object.values(SERVICES).flatMap(function (service) {
      return service.points.filter(function (point) { return point.shape; }).map(function (point) {
        return '<polygon class="shape svc-shape" data-shape="' + esc(point.key) + '" points="' + point.shape + '"/>';
      });
    }).join('');

  pins.innerHTML = Object.entries(PLACES).map(function (entry, i) {
    var position = toPercent(entry[1].pin);
    return map.pinHtml({
      id: entry[0], name: entry[1].name,
      xPercent: position.x, yPercent: position.y,
      index: i, ring: true, className: entry[1].hazard ? 'tone-hazard' : ''
    });
  }).join('');

  /** Every service point, reachable by key whichever layer it belongs to. */
  var SVC_POINTS = {};
  Object.entries(SERVICES).forEach(function (entry) {
    entry[1].points.forEach(function (point) {
      SVC_POINTS[point.key] = Object.assign({ service: entry[0], tone: entry[1].tone }, point);
    });
  });

  // ---- search: GSL.search ranks places, listings and service points ------------

  var finder = GSL.search.create(GSL.campus);
  var missTimer = null;

  var selected = null;
  var svcSelected = null;
  var activeService = null;
  var rows = [];
  var activeRow = -1;

  badge.textContent = finder.idle().length;     // what a student can look up (staff-only places left out)

  /** Redraw the dropdown list for the current search term. */
  function renderList() {
    var needle = search.value.trim().toLowerCase();
    rows = needle ? finder.query(search.value) : finder.idle();   // buildings only, when idle
    activeRow = -1;

    // A search that finds nothing is reported (no personal details) once the
    // student stops typing, so the gaps in the data can be filled.
    clearTimeout(missTimer);
    if (!rows.length) {
      var missed = search.value;
      missTimer = setTimeout(function () { GSL.feedback.miss(missed, 'search'); }, 1500);
      list.innerHTML = '<li class="empty"><b>No match for &ldquo;' + esc(search.value.trim()) + '&rdquo;</b>' +
        'Try a building, an office such as Registry or Bookshop, or what you need, like &ldquo;pay fees&rdquo;.</li>';
      return;
    }

    list.innerHTML = rows.map(function (row, i) {
      var current = row.id === selected && !row.sub;
      return '<li role="none">' +
        '<button type="button" role="option" data-i="' + i + '" data-id="' + esc(row.id) + '"' +
        ' data-room="' + esc(row.kind === 'room' ? row.label : '') + '"' +
        (row.svc ? ' data-service="' + esc(row.svc.service) + '" data-point="' + esc(row.svc.key) + '"' +
          ' data-label="' + esc(row.svc.label || '') + '"' : '') +
        (current ? ' aria-current="true" aria-selected="true"' : ' aria-selected="false"') + '>' +
          '<span class="glyph' + (row.hazard ? ' hazard' : '') + '">' + (row.hazard ? icon('WARN')
            : row.kind === 'service' ? (row.svc.service === 'clinic' ? icon('CROSS') : icon('WC'))
            : row.kind === 'room' ? icon('DOOR') : icon('PIN')) + '</span>' +
          '<span class="txt"><b>' + esc(row.label) + '</b>' +
          (row.hazard ? '<small class="hazard-note">Hazard: access restricted</small>'
            : row.sub ? '<small>' + (row.kind === 'room' ? 'in ' : '') + esc(row.sub) + '</small>' : '') + '</span>' +
        '</button></li>';
    }).join('');
  }

  // ---- locations dropdown ---------------------------------------------------

  var dropdown = map.createDropdown({
    button: document.getElementById('browseBtn'),
    panel: document.getElementById('browsePanel'),
    onOpen: function () {
      search.value = '';
      renderList();
      search.focus();
    }
  });

  /** Move the keyboard highlight through the list, wrapping at both ends. */
  function setActiveRow(i) {
    var buttons = list.querySelectorAll('button[data-i]');
    if (!buttons.length) return;
    activeRow = (i + buttons.length) % buttons.length;
    buttons.forEach(function (button) { button.classList.remove('active'); });
    buttons[activeRow].classList.add('active');
    buttons[activeRow].scrollIntoView({ block: 'nearest' });
  }

  search.addEventListener('input', renderList);
  search.addEventListener('keydown', function (event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveRow(activeRow + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveRow(activeRow - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      var row = rows[activeRow >= 0 ? activeRow : 0];
      if (row) pick(row.id, row.kind === 'room' ? row.label : '', row.svc);
    }
  });

  list.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-id]');
    if (!button) return;
    pick(button.dataset.id, button.dataset.room || '',
      button.dataset.point ? { service: button.dataset.service, key: button.dataset.point, label: button.dataset.label } : null);
  });

  /**
   * Picking from the dropdown closes it first, so the panel and the details
   * card are never on screen together and the map stays readable on small
   * screens.
   */
  function pick(id, room, svc) {
    dropdown.close(false);
    if (svc) {
      // "All washrooms": the sheet listing every one, with distances from where the route starts.
      if (svc.key.indexOf('nearest:') === 0) { setService(svc.service, { sheet: true }); canvas.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
      if (activeService !== svc.service) setService(svc.service);
      zoomTo(SVC_POINTS[svc.key].pin); selectService(svc.key);
      canvas.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      return;
    }
    if (activeService) setService(null);
    zoomTo(PLACES[id].pin);
    select(id, room, true);
    canvas.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---- zoom and pan ----------------------------------------------------------
  /*
   * The plan can be zoomed onto a place (picked from the list) or onto a route.
   * .layer is scaled and moved with one transform, so pins, footprints, the
   * and the route line all stay on the plan; pins are counter-scaled
   * in CSS (--z) so they keep their size. While zoomed the plan can be dragged,
   * and "Whole map", closing a card, sheet or route, or a double-click on the
   * map goes back to the whole campus. Zoom stays between MIN_ZOOM and MAX_ZOOM, and the
   * view is never panned off the campus (see campusInView).
   */
  var layer = canvas.querySelector('.layer');
  var mapTools = document.getElementById('mapTools');
  var view = { s: 1, tx: 0, ty: 0, fit: false };

  /**
   * Sizes that follow the screen: the header's height (the sticky controls and
   * side panel sit below it) and the pin names, which grow with the map's width
   * so they stay readable on a big map (11.5 px on phones, up to 14.5 px).
   */
  function measureLayout() {
    document.documentElement.style.setProperty('--header-h', document.querySelector('header').offsetHeight + 'px');
    canvas.style.setProperty('--pin-font', Math.max(11.5, Math.min(14.5, canvas.clientWidth / 66)).toFixed(1) + 'px');
  }
  measureLayout();
  window.addEventListener('resize', measureLayout);
  // "Whole map": back to the whole campus after zooming in. Top-left of the control row.
  var wholeBtn = document.createElement('button');
  wholeBtn.type = 'button';
  wholeBtn.className = 'whole-map';
  wholeBtn.title = 'Show the whole campus';
  wholeBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg><span>Whole map</span>';
  mapTools.insertBefore(wholeBtn, mapTools.firstChild);

  // The campus outline in plan units, and points spread over it, for the pan limit below.
  var CAMPUS = (GSL.geo.outline || []).map(function (ll) { return GSL.geo.toPlan(ll[0], ll[1]); });
  var CAMPUS_SAMPLES = [];
  (function () {
    if (!CAMPUS.length) return;
    var xs = CAMPUS.map(function (p) { return p[0]; }), ys = CAMPUS.map(function (p) { return p[1]; });
    for (var x = Math.min.apply(null, xs); x <= Math.max.apply(null, xs); x += 16) {
      for (var y = Math.min.apply(null, ys); y <= Math.max.apply(null, ys); y += 16) {
        if (inside([x, y], CAMPUS)) CAMPUS_SAMPLES.push([x, y]);
      }
    }
  }());
  function inside(p, poly) {
    var c = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      if ((poly[i][1] > p[1]) !== (poly[j][1] > p[1]) && p[0] < (poly[j][0] - poly[i][0]) * (p[1] - poly[i][1]) / (poly[j][1] - poly[i][1]) + poly[i][0]) c = !c;
    }
    return c;
  }

  function zoomScale() { return window.matchMedia(map.SHEET_BREAKPOINT).matches ? 2.2 : 1.7; }

  var MIN_ZOOM = 0.7, MAX_ZOOM = 2.6;

  /**
   * How much of the campus a view shows: the share of the campus outline in
   * view, or (zoomed in) the share of the view that is campus, whichever is
   * larger. At least 0.6 means the map can never be left on empty ground.
   */
  function campusInView(s, tx, ty) {
    if (!CAMPUS_SAMPLES.length) return 1;
    var bl = layer.offsetLeft, bt = layer.offsetTop, lw = layer.offsetWidth, lh = layer.offsetHeight;
    var cw = canvas.clientWidth, ch = canvas.clientHeight;
    var seen = 0;
    CAMPUS_SAMPLES.forEach(function (p) {
      var x = bl + tx + s * p[0] / PLAN.width * lw, y = bt + ty + s * p[1] / PLAN.height * lh;
      if (x >= 0 && x <= cw && y >= 0 && y <= ch) seen++;
    });
    var fill = 0, n = 0;
    for (var gx = 0.05; gx < 1; gx += 0.1) {
      for (var gy = 0.05; gy < 1; gy += 0.1) {
        var px = ((gx * cw - bl - tx) / s) / lw * PLAN.width, py = ((gy * ch - bt - ty) / s) / lh * PLAN.height;
        n++; if (inside([px, py], CAMPUS)) fill++;
      }
    }
    return Math.max(seen / CAMPUS_SAMPLES.length, fill / n);
  }

  /** Move tx/ty the least distance towards the campus centre that shows enough of it. */
  function keepCampusInView() {
    var ENOUGH = 0.65;          // a little over the 60% promised, so rounding can't dip below it
    if (campusInView(view.s, view.tx, view.ty) >= ENOUGH) return;
    var bl = layer.offsetLeft, bt = layer.offsetTop;
    var cx = CAMPUS_SAMPLES.reduce(function (a, p) { return a + p[0]; }, 0) / CAMPUS_SAMPLES.length;
    var cy = CAMPUS_SAMPLES.reduce(function (a, p) { return a + p[1]; }, 0) / CAMPUS_SAMPLES.length;
    var goal = [canvas.clientWidth / 2 - bl - view.s * cx / PLAN.width * layer.offsetWidth,
      canvas.clientHeight / 2 - bt - view.s * cy / PLAN.height * layer.offsetHeight];
    var lo = 0, hi = 1, from = [view.tx, view.ty];
    for (var k = 0; k < 12; k++) {
      var mid = (lo + hi) / 2;
      if (campusInView(view.s, from[0] + (goal[0] - from[0]) * mid, from[1] + (goal[1] - from[1]) * mid) >= ENOUGH) hi = mid; else lo = mid;
    }
    view.tx = from[0] + (goal[0] - from[0]) * hi;
    view.ty = from[1] + (goal[1] - from[1]) * hi;
  }

  function applyView(animate) {
    var bl = layer.offsetLeft, bt = layer.offsetTop;
    var cw = canvas.clientWidth, ch = canvas.clientHeight;
    view.s = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.s));
    var s = view.s;
    if (!view.fit && s <= 1.001) { view.s = s = 1; view.tx = view.ty = 0; }
    // Normally the visible box stays inside the area the unzoomed map shows. A
    // route fit is centred exactly as asked (it may zoom out a little, or show
    // a strip past the campus edge), so both ends are always in view.
    if (!view.fit) {
      view.tx = Math.min((s - 1) * bl, Math.max((1 - s) * (cw - bl), view.tx));
      view.ty = Math.min((s - 1) * bt, Math.max((1 - s) * (ch - bt), view.ty));
    }
    if (s !== 1 || view.tx || view.ty) keepCampusInView();
    layer.classList.toggle('glide', !!animate);
    var plain = s === 1 && !view.tx && !view.ty;
    layer.style.transform = plain ? '' : 'translate(' + view.tx.toFixed(1) + 'px,' + view.ty.toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
    layer.style.setProperty('--z', s.toFixed(3));
    canvas.classList.toggle('zoomed', s > 1);
    wholeBtn.classList.toggle('zoomed', s !== 1 || !!view.tx || !!view.ty);
    if (!animate) placeInfo();
  }

  /**
   * Centre the map on a plan point at the given scale.
   * @param {object} [box] the part of the map to centre in ({x, y, w, h} in
   *   map pixels); the whole map when left out
   */
  function zoomTo(xy, scale, box) {
    if (!box) view.fit = false;          // a place picked from the list: the normal view
    box = box || { x: 0, y: 0, w: canvas.clientWidth, h: canvas.clientHeight };
    view.s = scale || zoomScale();
    view.tx = box.x + box.w / 2 - layer.offsetLeft - view.s * xy[0] / PLAN.width * layer.offsetWidth;
    view.ty = box.y + box.h / 2 - layer.offsetTop - view.s * xy[1] / PLAN.height * layer.offsetHeight;
    applyView(true);
  }

  /**
   * The part of the map a route should be fitted into: what is on screen
   * (below the header) and not under the directions card, which on wider
   * screens sits over the map's bottom-left corner.
   */
  function freeBox() {
    var c = canvas.getBoundingClientRect();
    var headerBottom = document.querySelector('header').getBoundingClientRect().bottom;
    var toolsBottom = mapTools.getBoundingClientRect().bottom;      // sticky on wider screens
    var b = { l: c.left, t: Math.max(c.top, headerBottom, toolsBottom), r: c.right, b: Math.min(c.bottom, window.innerHeight - 6) };
    if (b.b - b.t < 160) b = { l: c.left, t: c.top, r: c.right, b: c.bottom };    // map mostly off screen: use all of it
    return { x: b.l - c.left, y: b.t - c.top, w: Math.max(80, b.r - b.l), h: Math.max(80, b.b - b.t) };
  }

  /**
   * Wider screens: the map can be taller than the window. Before fitting a
   * route, scroll the page so the route's stretch of the map is centred in the
   * part of the window below the header and the sticky controls (nothing to do
   * if the whole map is already on screen).
   * @param {number} y0 @param {number} y1  the route's top and bottom, in plan units
   */
  function bringMapIntoView(y0, y1) {
    if (window.matchMedia(map.SHEET_BREAKPOINT).matches) return;
    var c = canvas.getBoundingClientRect();
    var bandTop = document.querySelector('header').getBoundingClientRect().bottom + mapTools.offsetHeight;
    var bandH = window.innerHeight - bandTop - 6;
    if (c.top >= bandTop - 1 && c.bottom <= window.innerHeight) return;
    var k = layer.offsetHeight / PLAN.height;
    var mid = layer.offsetTop + (y0 + y1) / 2 * k;                 // route's middle, from the map's top, unzoomed
    var canvasTop = Math.min(bandTop, Math.max(bandTop + bandH - canvas.clientHeight, bandTop + bandH / 2 - mid));
    window.scrollTo(0, Math.max(0, window.scrollY + c.top - canvasTop));
  }

  /** Zoom so every plan point in the list is in view (used for routes). */
  function fitTo(points) {
    if (!points || !points.length) return;
    var xs = points.map(function (p) { return p[0]; }), ys = points.map(function (p) { return p[1]; });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
    // A very short route (or a start at the destination) still shows its
    // surroundings: never fit to less than about 40 x 40 m of the plan.
    var MIN = 280;
    if (x1 - x0 < MIN) { x0 -= (MIN - (x1 - x0)) / 2; x1 = x0 + MIN; }
    if (y1 - y0 < MIN) { y0 -= (MIN - (y1 - y0)) / 2; y1 = y0 + MIN; }
    var w = (x1 - x0) * layer.offsetWidth / PLAN.width, h = (y1 - y0) * layer.offsetHeight / PLAN.height;
    bringMapIntoView(y0, y1);
    var box = freeBox(), pad = 30;
    // On wider screens a long route on a short window may zoom out a little, so
    // both ends are in view; phones keep the whole map as the farthest view.
    var least = window.matchMedia(map.SHEET_BREAKPOINT).matches ? 1 : 0.7;
    var s = Math.max(least, Math.min(zoomScale(), box.w / (w + pad * 2), box.h / (h + pad * 2)));
    view.fit = true;
    zoomTo([(x0 + x1) / 2, (y0 + y1) / 2], s, box);
  }

  function resetView() { view.s = 1; view.fit = false; applyView(true); }

  wholeBtn.addEventListener('click', function (event) { event.stopPropagation(); resetView(); });
  // A double-click (or double-tap) on the map, not on a pin, goes back to the whole campus.
  canvas.addEventListener('dblclick', function (event) {
    if (event.target.closest('.pin')) return;
    event.preventDefault();
    resetView();
  });
  window.addEventListener('resize', function () { applyView(false); });
  // Keep the desktop details card beside its pointer once the zoom settles.
  layer.addEventListener('transitionend', function (event) {
    if (event.target !== layer) return;
    declutter();
    placeInfo();
  });

  // Drag to pan while zoomed. A drag never counts as a tap on a pin.
  var drag = null, dragged = false;
  canvas.addEventListener('pointerdown', function (event) {
    if (view.s === 1 || event.button > 0 || event.target.closest('.info,.svc-bar,.notes')) return;
    drag = { x: event.clientX, y: event.clientY, tx: view.tx, ty: view.ty, id: event.pointerId };
    dragged = false;
  });
  canvas.addEventListener('pointermove', function (event) {
    if (!drag || event.pointerId !== drag.id) return;
    // A release outside the window never reaches the page: a move with no button held ends the drag.
    if (event.pointerType === 'mouse' && !event.buttons) { drag = null; return; }
    var dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!dragged && Math.hypot(dx, dy) < 6) return;
    if (!dragged) { dragged = true; view.fit = false; try { canvas.setPointerCapture(drag.id); } catch (e) { /* already released */ } }
    view.tx = drag.tx + dx; view.ty = drag.ty + dy;
    applyView(false);
  });
  function endDrag() { drag = null; }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('click', function (event) {
    if (dragged) { dragged = false; event.stopPropagation(); event.preventDefault(); }
  }, true);

  // ---- pointers and shapes light each other up ------------------------------

  function hot(id, on) {
    var shape = shapeOf(id);
    var pin = pinOf(id);
    if (shape) shape.classList.toggle('hot', on && id !== selected);
    if (pin) pin.classList.toggle('hot', on && id !== selected);
  }

  map.delegatePlaceEvents([shapes, pins], {
    onHot: hot,
    onSelect: function (id) { select(id, ''); }
  });

  // ---- selection ------------------------------------------------------------

  // ---- names that would overlap ----------------------------------------------
  /*
   * Two pins close together ("Main Washroom" and "East Wing Washroom") would
   * print their names on top of each other. Names are placed in order (the
   * selected pin first): one that would overlap a name already placed moves
   * below its arrow, and if it still overlaps it is hidden until its pin is
   * hovered, focused or selected.
   */
  var declutterFrame = 0;
  function declutter() {
    cancelAnimationFrame(declutterFrame);
    declutterFrame = requestAnimationFrame(function () {
      var list = [];
      if (!svcpins.hidden) list = list.concat([].slice.call(svcpins.querySelectorAll('.pin')));
      if (!pins.classList.contains('dim')) list = list.concat([].slice.call(pins.querySelectorAll('.pin')));
      list.forEach(function (p) { p.classList.remove('chip-below', 'chip-left', 'chip-right', 'chip-hidden'); });
      canvas.classList.add('measuring');      // pins hold still while their names are measured
      list.sort(function (a, b) { return b.classList.contains('on') - a.classList.contains('on'); });
      // Every visible arrow is taken space too: a name must not cover another pin.
      var kept = list.map(function (p) {
        var a = p.querySelector('.arrow').getBoundingClientRect();
        return a.width ? { l: a.left, r: a.right, t: a.top, b: a.bottom, p: p } : null;
      }).filter(Boolean);
      function box(p) {
        var c = p.querySelector('.chip');
        if (!c) return null;
        var r = c.getBoundingClientRect();
        // Measured at rest (no bob), with a small gap.
        return r.width && r.height ? { l: r.left - 2, r: r.right + 2, t: r.top - 2, b: r.bottom + 2 } : null;
      }
      function hits(r, p) { return kept.some(function (k) { return k.p !== p && r.l < k.r && r.r > k.l && r.t < k.b && r.b > k.t; }); }
      // A name cut off by the map's edge (the Refuse Collection Point sits right at the top) is moved too.
      var edge = canvas.getBoundingClientRect();
      function cut(r) { return r.t < edge.top || r.b > edge.bottom || r.l < edge.left || r.r > edge.right; }
      // Above the pin, else below it, else beside it (left, then right): the first that is clear.
      var SPOTS = ['chip-below', 'chip-left', 'chip-right'];
      list.forEach(function (p) {
        var r = box(p);
        if (!r) return;
        if (!hits(r, p) && !cut(r)) { kept.push(r); return; }
        for (var i = 0; i < SPOTS.length; i++) {
          p.classList.add(SPOTS[i]);
          var alt = box(p);
          if (alt && !hits(alt, p) && !cut(alt)) { kept.push(alt); return; }
          p.classList.remove(SPOTS[i]);
        }
        if (!hits(r, p)) { kept.push(r); return; }      // nowhere better: keep it above, even if cut off
        p.classList.add('chip-hidden');
      });
      canvas.classList.remove('measuring');
    });
  }
  window.addEventListener('resize', declutter);
  window.addEventListener('load', declutter);
  setTimeout(declutter, 0);

  // ---- one sheet at a time ----------------------------------------------------
  /*
   * The place card, the directions card and the assistant never sit on top of
   * each other. body classes say which are showing and CSS hides what would be
   * covered: an open place card hides the directions card (the route line
   * stays) and, on narrower screens, the Ask button; an open assistant closes
   * the place card. On narrow screens the assistant shrinks to a one-line bar
   * when a route is drawn, so the answer and the route can be seen together.
   */
  /** True when the assistant is docked in the page rather than floating over it (it floats in this layout). */
  function wide() { return getComputedStyle(document.getElementById('chatPanel')).position !== 'fixed'; }
  var infoRelease = null;

  function showInfo(first) {
    info.hidden = false;
    document.body.classList.add('info-open');
    var phone = window.matchMedia(map.SHEET_BREAKPOINT).matches;
    if (chat && phone) chat.minimize();
    if (infoRelease) infoRelease(null);
    infoRelease = map.trapFocus(info, first || info.querySelector('.close'));
  }

  /**
   * Tablets and desktops: keep the pop-up beside its pin and inside the part of
   * the map that is on screen (below the header and the sticky controls, above
   * the bottom of the window), so opening one never needs a scroll.
   */
  function placeInfo() {
    if (info.hidden || window.matchMedia(map.SHEET_BREAKPOINT).matches) return;
    var anchor = selected ? pinOf(selected) : svcSelected ? pinOf(svcSelected) : svcpins.querySelector('.pin');
    if (!anchor) return;
    map.placeCard(canvas, anchor, info);
    var c = canvas.getBoundingClientRect();
    var top = Math.max(document.querySelector('header').getBoundingClientRect().bottom, mapTools.getBoundingClientRect().bottom) + 8;
    var bottom = window.innerHeight - 10;
    var y = parseFloat(info.style.getPropertyValue('--py')) || 0;
    var h = info.offsetHeight;
    var screenY = c.top + y;
    if (screenY + h > bottom) screenY = bottom - h;
    if (screenY < top) screenY = top;
    y = Math.max(10, Math.min(c.height - h - 10, screenY - c.top));
    info.style.setProperty('--py', y.toFixed(1) + 'px');
  }
  window.addEventListener('scroll', placeInfo, { passive: true });

  function hideInfo(focusTo) {
    info.hidden = true;
    document.body.classList.remove('info-open');
    if (infoRelease) { var r = infoRelease; infoRelease = null; r(focusTo); }
  }

  /**
   * Close the place card or a Clinic/Washrooms sheet. Closing one goes back to
   * the whole-campus view, unless keepView (a route is about to be framed).
   */
  function clear(focusTo, keepView) {
    var wasOpen = !!(svcSheet || svcSelected || selected);
    if (wasOpen && !keepView) resetView();
    if (svcSheet && !svcSelected && !selected) { svcSheet = null; hideInfo(focusTo); return; }
    if (svcSelected) {
      var svcPin = pinOf(svcSelected);
      if (svcPin) svcPin.classList.remove('on');
      svcSelected = null;
      hideInfo(focusTo);
    }
    if (!selected) return;
    var shape = shapeOf(selected);
    var pin = pinOf(selected);
    if (shape) shape.classList.remove('on', 'flash');
    if (pin) pin.classList.remove('on');   // dropping .on puts it back in the loop
    selected = null;
    hideInfo(focusTo);
  }

  /**
   * Build the details card for one building.
   * @param {object} place an entry from GSL.campus.places
   * @param {string} room a room name to highlight, or ''
   * @returns {string}
   */
  function cardHtml(place, room) {
    var count = place.rooms ? place.rooms.length : 0;
    return '<button type="button" class="close" aria-label="Close details">' + icon('CLOSE') + '</button>' +
      '<h2 id="info-title">' + esc(place.name) + '</h2>' +
      '<p class="desc">' + esc(place.desc) + '</p>' +
      '<div class="facts">' +
        '<span class="fact">' + icon('NEAR') + 'Near ' + esc(place.near) + '</span>' +
        (count ? '<span class="fact tally">' + icon('ROOM') + count +
          (count === 1 ? ' listing' : ' listings') + '</span>' : '') +
        (place.hazard ? '<span class="fact hazard">' + icon('WARN') + 'Hazard: access restricted</span>'
          : place.restricted ? '<span class="fact warn">' + icon('LOCK') + 'No student access</span>' : '') +
      '</div>' +
      (count
        ? '<h3>Inside this building</h3><ul class="rooms">' +
          place.rooms.map(function (entry) {
            return '<li' + (entry === room ? ' class="match"' : '') + '>' + esc(entry) + '</li>';
          }).join('') +
          '</ul>'
        : '') +
      (place.restricted ? '' : DIR_BTN);
  }

  /** Make the card's Directions button start a route, then get out of the way. */
  function wireDirections(request) {
    var button = info.querySelector('.dir-btn');
    if (!button) return;
    button.addEventListener('click', function () {
      clear(false, true);
      router.to(request);
      if (!routeBar.hidden) routeBar.focus({ preventScroll: true });   // focus moves to the directions card
    });
  }

  /**
   * @param {string} id
   * @param {string} room a room name to highlight in the card, or ''
   * @param {boolean} [flash] pulse the footprint, for a pick made from the list
   */
  function select(id, room, flash) {
    var place = PLACES[id];
    if (!place) return;

    if (selected) {
      var wasShape = shapeOf(selected);
      var wasPin = pinOf(selected);
      if (wasShape) wasShape.classList.remove('on', 'flash');
      if (wasPin) wasPin.classList.remove('on');
    }
    selected = id;

    var shape = shapeOf(id);
    shape.classList.remove('hot');
    shape.classList.add('on');
    if (flash) {
      shape.classList.remove('flash');
      void shape.getBBox();               // force a reflow so the pulse restarts
      shape.classList.add('flash');
    }

    var pin = pinOf(id);
    pin.classList.add('on');              // stops the bounce and lands the pointer
    pin.classList.remove('hot');

    info.innerHTML = cardHtml(place, room);
    info.classList.toggle('hazard', !!place.hazard);
    wireDirections({ place: id, room: room });
    showInfo();
    map.replayEntrance(info, placeInfo);
    info.querySelector('.close').addEventListener('click', function () { clear(pin); });
  }

  // ---- emergency service layers ---------------------------------------------

  /**
   * Show one service layer, or clear all of them. Calling this with the layer
   * that is already showing turns it off.
   * @param {string|null} key a key of GSL.campus.services
   */
  var svcSheet = null;     // the service whose sheet is open
  function setService(key, opts) {
    clear();
    svcSheet = null;

    // Wipe whatever layer was showing.
    shapes.querySelectorAll('.tone-red,.tone-blue,.soft-red,.soft-blue').forEach(function (el) {
      el.classList.remove('tone-red', 'tone-blue', 'soft-red', 'soft-blue');
    });

    var turningOff = activeService === key || !key;
    Object.values(SERVICES).forEach(function (service) {
      document.getElementById(service.button)
        .setAttribute('aria-pressed', String(!turningOff && service === SERVICES[key]));
    });

    if (turningOff) {
      activeService = null;
      svcpins.hidden = true;
      svcpins.innerHTML = '';
      pins.classList.remove('dim');
      return;
    }

    var service = SERVICES[key];
    activeService = key;
    svcpins.innerHTML = service.points.map(function (point, i) {
      var position = toPercent(point.pin);
      return map.pinHtml({
        id: point.key, name: point.name,
        xPercent: position.x, yPercent: position.y,
        index: i, className: 'tone-' + service.tone,
        data: { svc: point.key }, ring: true
      });
    }).join('');
    svcpins.hidden = false;
    pins.classList.add('dim');

    // Tint every building that holds one of these, so the whole area reads at
    // a glance; where the unit has its own footprint, that gets the stronger fill.
    service.points.forEach(function (point) {
      var own = point.shape && shapes.querySelector('[data-shape="' + point.key + '"]');
      var parent = shapeOf(point.parent);
      if (parent) parent.classList.add((own ? 'soft-' : 'tone-') + service.tone);
      if (own) own.classList.add('tone-' + service.tone);
    });
    declutter();
    if (opts && opts.sheet) serviceSheet(key);
  }

  /**
   * The sheet a Clinic or Washrooms button opens: the clinic with its
   * Directions, or every washroom (nearest first, from the router's own
   * ranking) each with Directions. Close (or the button again) clears it all.
   */
  function serviceSheet(key) {
    var service = SERVICES[key];
    var body;
    if (service.points.length === 1) {
      var p = service.points[0];
      body = '<h2 id="info-title">' + esc(p.name) + '</h2>' +
        '<p class="desc">' + esc(p.desc) + '</p>' +
        '<p class="where"><b>Where it is</b>' + esc(p.where) + '</p>' +
        howToGet({ svc: p.key, parent: p.parent, label: p.name }) +
        '<button type="button" class="dir-btn" data-svc-go="' + esc(p.key) + '">' + DIR_ICON + 'Directions</button>';
    } else {
      var rank = router.rankService(key);
      var from = 'from ' + (/^the /i.test(rank.from) ? rank.from : 'the ' + rank.from);
      body = '<h2 id="info-title">' + esc(service.name) + ' (' + service.points.length + ')</h2>' +
        '<p class="desc">Distances ' + esc(from) + (rank.stepFree ? ' (No stairs on)' : '') + '.</p>' +
        '<ul class="svc-list">' + rank.items.map(function (x) {
          var top = x.point.name === rank.recommended;
          return '<li>' + '<div><b>' + esc(x.point.name) + '</b>' + (top ? ' <span class="chat-tag">' + esc(rank.label) + '</span>' : '') +
            '<small>' + (x.ok ? (x.metres ? x.metres + ' m' : 'in the same building') + (x.note ? ' &middot; ' + esc(x.note) : '')
              : (rank.stepFree ? 'No route confirmed free of stairs' : 'No route mapped')) + '</small></div>' +
            '<button type="button" class="dir-btn small" data-svc-go="' + esc(x.point.key) + '" aria-label="Directions to the ' + esc(x.point.name) + '">' + DIR_ICON + 'Directions</button></li>';
        }).join('') + '</ul>';
    }
    info.classList.remove('hazard');
    info.innerHTML = '<button type="button" class="close" aria-label="Close and clear the ' + esc(service.name.toLowerCase()) + '">' + icon('CLOSE') + '</button>' + body;
    info.querySelectorAll('[data-svc-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        var point = SVC_POINTS[b.dataset.svcGo];
        clear(false, true);
        router.to({ svc: point.key, parent: point.parent, label: point.name });
        if (!routeBar.hidden) routeBar.focus({ preventScroll: true });
      });
    });
    info.querySelector('.close').addEventListener('click', function () { setService(null); document.getElementById(service.button).focus(); });
    svcSheet = key;
    showInfo();
    var anchor = svcpins.querySelector('.pin');
    map.replayEntrance(info, placeInfo);
  }

  function selectService(key) {
    var point = SVC_POINTS[key];
    if (!point) return;

    if (svcSelected) {
      var was = pinOf(svcSelected);
      if (was) was.classList.remove('on');
    }
    svcSelected = key;

    var pin = pinOf(key);
    pin.classList.add('on');

    var isClinic = point.service === 'clinic';
    info.classList.remove('hazard');
    info.innerHTML =
      '<button type="button" class="close" aria-label="Close details">' + icon('CLOSE') + '</button>' +
      '<h2 id="info-title">' + esc(point.name) + '</h2>' +
      '<p class="desc">' + esc(point.desc) + '</p>' +
      '<div class="facts">' +
        '<span class="fact ' + (isClinic ? 'clinic' : 'wc') + '">' +
        (isClinic ? icon('CROSS') : icon('WC')) + esc(SERVICES[point.service].name) + '</span>' +
        '<span class="fact">' + icon('NEAR') + 'In ' + esc(PLACES[point.parent].name) + '</span>' +
      '</div>' +
      '<p class="where"><b>Where it is</b>' + esc(point.where) + '</p>' +
      howToGet({ svc: key, parent: point.parent, label: point.name }) + DIR_BTN;
    wireDirections({ svc: key, parent: point.parent, label: point.name });

    showInfo();
    map.replayEntrance(info, placeInfo);
    info.querySelector('.close').addEventListener('click', function () { clear(pin); });
  }

  /**
   * "How to get there", written from the same route the Directions button
   * draws (router.measure), so the card can never contradict the steps.
   */
  function howToGet(request) {
    if (!router) return '';
    var m = router.measure(request);
    var from = router.start();
    var fromText = 'from ' + (/^the /i.test(from.name) ? from.name : 'the ' + from.name);
    if (!m.ok) return '<p class="where"><b>How to get there</b>' + esc(m.text) + '</p>';
    if (m.arrived || !m.steps.length) return '<p class="where"><b>How to get there</b>Your route starts here (From: ' + esc(from.name) + ').</p>';
    return '<div class="where"><b>How to get there ' + esc(fromText) + ' (' + m.metres + ' m)</b><ol>' +
      m.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol></div>';
  }

  svcpins.addEventListener('click', function (event) {
    var el = event.target.closest('[data-svc]');
    if (el) selectService(el.dataset.svc);
  });

  Object.keys(SERVICES).forEach(function (key) {
    document.getElementById(SERVICES[key].button)
      .addEventListener('click', function () { setService(key, { sheet: true }); });
  });

  // ---- labels on / off ------------------------------------------------------

  map.createLabelsToggle(document.getElementById('btnLabels'), function (visible) {
    pins.classList.toggle('off', !visible);
    declutter();
  });

  // ---- dismissal and repositioning ------------------------------------------

  canvas.addEventListener('click', function (event) {
    if (!event.target.closest('[data-id]') && !event.target.closest('#info')) clear();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (dropdown.isOpen()) dropdown.close(true);
    else if (svcSheet && !svcSelected) { var btn = document.getElementById(SERVICES[svcSheet].button); setService(null); btn.focus(); }
    else if (selected || svcSelected) clear();
    else if (!routeBar.hidden && routeBar.contains(document.activeElement)) {
      router.clear();
      document.getElementById('browseBtn').focus();
    }
  });

  window.addEventListener('resize', placeInfo);

  // ---- directions -----------------------------------------------------------

  var routeBar = document.getElementById('routeBar');
  routeBar.tabIndex = -1;               // focus lands here after Directions
  var chat = null;                      // set below
  new MutationObserver(function () {
    document.body.classList.toggle('route-open', !routeBar.hidden);
    sideState();
  }).observe(routeBar, { attributes: true, attributeFilter: ['hidden'] });

  /** The side area shows only while it has something in it (no blank column). */
  function sideState() {
    var b = document.body.classList;
    var empty = !(b.contains('route-open') || b.contains('chat-open') || b.contains('chat-bar'));
    if (empty !== b.contains('side-empty')) b.toggle('side-empty', empty);
  }
  new MutationObserver(sideState).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  sideState();
  // The map changes width when the side panel opens or closes: keep the view and names in step.
  if (window.ResizeObserver) {
    var lastW = canvas.clientWidth;
    new ResizeObserver(function () {
      if (canvas.clientWidth === lastW) return;
      lastW = canvas.clientWidth;
      measureLayout();
      applyView(false);
      declutter();
    }).observe(canvas);
  }

  /** On phones the card is below the map: bring it into view without losing the map. */
  function revealRoute() {
    if (wide() || !window.matchMedia(map.SHEET_BREAKPOINT).matches || routeBar.hidden) return;
    var r = routeBar.getBoundingClientRect();
    var bottomReserve = 84;            // the Ask button / the assistant's bar
    var over = r.bottom - (window.innerHeight - bottomReserve);
    if (over > 0) window.scrollBy({ top: Math.min(over, r.top - 70), behavior: 'auto' });
  }

  var router = GSL.route.init({
    layer: layer, bar: document.getElementById('routeBar'),
    // A new route: close the place card, show all of the route, keep its card in view.
    onRoute: function (points) {
      if (!points) return;
      clear(false, true);    // keep focus where it is (the assistant's input, say); the route is framed next
      // After the card is drawn, so the fit can keep the route clear of it.
      setTimeout(function () { revealRoute(); fitTo(points); }, 0);
    },
    // Closing the directions closes whatever was opened with them.
    onClear: function () { clear(); resetView(); }
  });

  // ---- campus assistant (answers only from the campus data) -------------------

  chat = GSL.chat.init({
    finder: finder, router: router,
    launcher: document.getElementById('chatLaunch'),
    panel: document.getElementById('chatPanel'),
    show: function (row) {
      if (!wide()) chat.minimize();
      pick(row.id, row.kind === 'room' ? row.label : '', row.svc || null);
    },
    // A route answer: where the assistant would cover the route, shrink it to its one-line bar.
    onAnswer: function (a) { if (a.route && !wide()) chat.minimize(); if (a.route) setTimeout(revealRoute, 0); },
    // Opening the assistant closes the place card (one sheet at a time).
    onState: function (state) {
      if (state === 'open' && (selected || svcSelected)) clear(false);
      // The directions card comes back when the assistant shrinks or closes: keep it clear of the Ask button.
      if (state !== 'open') revealRoute();
    }
  });

  // Handles for the browser tests (tests/) and for checking routes in the console.
  GSL.app = { router: router, finder: finder, chat: chat, view: { zoomTo: zoomTo, fitTo: fitTo, reset: resetView, state: function () { return view; } } };

  map.pauseWhenOffscreen(canvas);
  renderList();
}(window.GSL));
