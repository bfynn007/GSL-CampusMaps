/**
 * route.js — walking directions across the campus's outdoor paths.
 *
 * Needs GSL.geo (for real distances), GSL.campus (places, services, routes)
 * and the self-hosted ngraph libraries (assets/vendor/).
 *
 *   var router = GSL.route.init({ layer, bar, locator, onRoute });
 *   router.to({ place: 'administration-block', room: 'Registry, ground floor' });
 *   router.to({ svc: 'wc-main' }, { from: 'the-dome', source: 'chat' });
 *   router.measure({ place: 'canteen' });   // distance only, nothing drawn
 *   router.update(fix);                     // call on every position fix
 *   router.clear();
 *
 * Where a route starts: the live blue dot (snapped to the nearest path), or,
 * with no position, the building picked in "From" (the Main Entrance until the
 * walker or the assistant picks another; clearing the route puts it back).
 *
 * Step-free: only links and doors CONFIRMED step-free are used (`stepFree:
 * true` in makola-routes.js). If there is no such route, or the destination's
 * access isn't known, no line is drawn and the card says so plainly. A normal
 * route is never drawn while Step-free is on.
 *
 * Distances: each step is rounded to 5 m and the total shown is the sum of the
 * steps, so the two always agree.
 *
 * Wording only ever names buildings and places from the campus data ("the
 * Administration Block"), never the network's own door or path labels, which
 * are working names for editing and not confirmed on site.
 *
 * The line only covers outdoor paths up to the building (plus the first-floor
 * walkway from the library to the Administration Block). Inside a building the
 * floor and wing are given in words from the places data.
 */
(function (GSL) {
  'use strict';

  var WALK_M_PER_MIN = 78;          // about 1.3 m/s
  var SNAP_MAX_M = 30;              // further than this from any path: no live start
  var OFF_ROUTE_M = 12;             // further than this from the line: re-route
  var ARRIVED_M = 12;               // closer than this to the door: arrived
  var MIN_GAP_MS = 2000;            // don't recompute more often than this
  // "Nearest washroom": a point up a flight of stairs counts as this much
  // further away, unless the walker is already in that building. So someone
  // outside is sent to a ground-floor washroom unless an upstairs one is
  // clearly closer.
  var UPSTAIRS_EXTRA_M = 40;
  // A ground-floor point inside a teaching block (`indoor: true`) counts as
  // this much further away, so visitors are sent to the Main Washroom unless
  // they are already in, or right beside, that block.
  var INDOOR_EXTRA_M = 25;
  var DEFAULT_START = 'gate';       // the Main Entrance

  var plan = GSL.campus.plan;

  /** An icon's markup, or '' if this icon set doesn't have it (never "undefined"). */
  function icon(name) { return (GSL.icons && typeof GSL.icons[name] === 'string') ? GSL.icons[name] : ''; }
  /** A value as text for a template: '' for undefined or null, never the words. */
  function txt(value) { return value === undefined || value === null ? '' : String(value); }

  // ---- distances ------------------------------------------------------------

  var KLAT = 111320, KLON = 111320 * Math.cos(5.5466 * Math.PI / 180);

  /** Metres between two plan points, measured through the geo model. */
  function metres(a, b) {
    var p = GSL.geo.toLatLon(a[0], a[1]);
    var q = GSL.geo.toLatLon(b[0], b[1]);
    return Math.hypot((p[0] - q[0]) * KLAT, (p[1] - q[1]) * KLON);
  }

  /** Closest point to `p` on the segment a-b, in plan space, with its fraction. */
  function project(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1];
    var len2 = dx * dx + dy * dy;
    var t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    return { xy: [a[0] + t * dx, a[1] + t * dy], t: t };
  }

  function lineLength(points) {
    var sum = 0;
    for (var i = 1; i < points.length; i++) sum += metres(points[i - 1], points[i]);
    return sum;
  }

  function distanceToLine(p, points) {
    var best = Infinity;
    for (var i = 1; i < points.length; i++) {
      var s = project(p, points[i - 1], points[i]);
      best = Math.min(best, metres(p, s.xy));
    }
    return best;
  }

  // ---- step-free facts --------------------------------------------------------

  /** true / false / null (unknown) for a link. */
  function edgeStepFree(edge) {
    var tag = edge[2] || {};
    if (tag.stepFree !== undefined) return tag.stepFree;
    if (tag.stairs) return false;
    var d = GSL.campus.routes.edgeStepFree;
    return d === undefined ? null : d;
  }

  /** true / false / null (unknown) for a door. */
  function doorStepFree(node) {
    return node.stepFree === undefined ? null : node.stepFree;
  }

  /** The floor named in a listing's detail ("first floor, ..."), 'ground' by default. */
  function floorOf(text) {
    var t = String(text || '').toLowerCase();
    if (/\bground floor/.test(t)) return 'ground';
    var m = t.match(/\b(first|second|third|upper|top) floors?\b/);
    return m ? (m[1] === 'top' ? 'upper' : m[1]) : 'ground';
  }

  // ---- the graph ------------------------------------------------------------

  /**
   * A fresh graph each time (it is tiny), so closing or reopening a link in
   * the data takes effect on the next route. Links marked blocked are left out,
   * and in step-free mode so is every link not confirmed step-free.
   */
  function buildGraph(routes, stepFree, openAll) {
    var graph = createGraph();
    Object.keys(routes.nodes).forEach(function (id) { graph.addNode(id, routes.nodes[id]); });
    routes.edges.forEach(function (edge) {
      if (isClosed(edge, stepFree, openAll)) return;
      var a = routes.nodes[edge[0]], b = routes.nodes[edge[1]];
      graph.addLink(edge[0], edge[1], { m: metres(a.xy, b.xy) });
    });
    return graph;
  }

  /**
   * A link walkers can't use: marked `avoid` (never for walking), closed, or
   * (in step-free mode) not confirmed step-free. `openAll` reopens closed
   * links only, to price a closure; it never brings back an avoided one.
   */
  function isClosed(edge, stepFree, openAll) {
    var tag = edge[2] || {};
    return !!(tag.avoid || (tag.blocked && !openAll) || (stepFree && edgeStepFree(edge) !== true));
  }

  function edgeTag(routes, x, y) {
    for (var k = 0; k < routes.edges.length; k++) {
      var e = routes.edges[k];
      if ((e[0] === x && e[1] === y) || (e[0] === y && e[1] === x)) return e[2] || {};
    }
    return {};
  }

  // ---- buildings a line must not cut through ---------------------------------

  var obstacleList = null;
  /**
   * What a route line must not cut through: every place that isn't open
   * ground, plus open ground marked `structure` (the ramp), as polygons.
   */
  function obstacles() {
    if (obstacleList) return obstacleList;
    var places = GSL.campus.places;
    obstacleList = Object.keys(places).filter(function (id) { return !places[id].open || places[id].structure; }).map(function (id) {
      var poly = parseShape(places[id].shape);
      var xs = poly.map(function (p) { return p[0]; }), ys = poly.map(function (p) { return p[1]; });
      return { id: id, poly: poly, box: [Math.min.apply(null, xs), Math.min.apply(null, ys), Math.max.apply(null, xs), Math.max.apply(null, ys)] };
    });
    return obstacleList;
  }

  function parseShape(shape) {
    return shape.trim().split(/\s+/).map(function (pair) { return pair.split(',').map(Number); });
  }

  function insidePolygon(p, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  /** How far inside a polygon a point is (0 when outside), in plan units. */
  function depthIn(p, poly) {
    if (!insidePolygon(p, poly)) return 0;
    var best = Infinity;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var s = project(p, poly[j], poly[i]).xy;
      best = Math.min(best, Math.hypot(p[0] - s[0], p[1] - s[1]));
    }
    return best;
  }

  /**
   * The building (or structure) a straight line from a to b cuts through, or
   * null. The line is sampled every plan unit and tested against each outline
   * in GSL.campus.places[].shape; a point more than half a unit inside counts.
   * A building that contains `a` itself (a walker inside it) doesn't count, nor
   * do the place ids in `ignore` (the buildings of the doors a link joins).
   */
  var CROSS_DEPTH = 0.5;
  function crossesBuilding(a, b, ignore) {
    if (onPassage(a, b)) return null;
    var steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    var list = obstacles();
    var lo = [Math.min(a[0], b[0]), Math.min(a[1], b[1])], hi = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    for (var k = 0; k < list.length; k++) {
      var poly = list[k].poly, box = list[k].box;
      if (ignore && ignore.indexOf(list[k].id) >= 0) continue;
      if (hi[0] < box[0] || lo[0] > box[2] || hi[1] < box[1] || lo[1] > box[3]) continue;   // nowhere near
      if (insidePolygon(a, poly)) continue;
      for (var i = 1; i < steps; i++) {
        var p = [a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps];
        if (depthIn(p, poly) > CROSS_DEPTH) return list[k].id;
      }
    }
    return null;
  }

  /**
   * The building a network link between two points cuts through, or null.
   * Links flagged `indoor` or `passage` are walkways through buildings and
   * always pass; the building of a door (or gate) at either end, and any
   * outline containing that door, are ignored.
   */
  function edgeCrosses(idA, idB) {
    var routes = GSL.campus.routes, A = routes.nodes[idA], B = routes.nodes[idB];
    if (!A || !B) return null;
    var tag = null;
    routes.edges.forEach(function (e) { if ((e[0] === idA && e[1] === idB) || (e[0] === idB && e[1] === idA)) tag = e[2] || {}; });
    if (tag && (tag.indoor || tag.passage)) return null;
    var ignore = [];
    [A, B].forEach(function (n) {
      if (n.kind !== 'door' && n.kind !== 'gate') return;
      if (n.place) ignore.push(n.place);
      obstacles().forEach(function (o) { if (insidePolygon(n.xy, o.poly)) ignore.push(o.id); });
    });
    return crossesBuilding(A.xy, B.xy, ignore);
  }

  /** Every link in the network that cuts through a building: [{ from, to, place }]. */
  function edgeCrossings() {
    var out = [];
    GSL.campus.routes.edges.forEach(function (e) {
      var hit = edgeCrosses(e[0], e[1]);
      if (hit) out.push({ from: e[0], to: e[1], place: hit });
    });
    return out;
  }

  /**
   * True when a..b runs along a link tagged `passage` (a walkway through a
   * building, such as the one between the library's second and third sections).
   */
  function onPassage(a, b) {
    var routes = GSL.campus.routes;
    return routes.edges.some(function (edge) {
      if (!edge[2] || !edge[2].passage) return false;
      var p = routes.nodes[edge[0]].xy, q = routes.nodes[edge[1]].xy;
      return [a, b].every(function (pt) {
        var s = project(pt, p, q).xy;
        return Math.hypot(pt[0] - s[0], pt[1] - s[1]) < 2;
      });
    });
  }

  /**
   * Attach a free point to the network by splitting the nearest link the walker
   * can reach in a straight line without going through a building.
   */
  function snap(graph, routes, point, id, stepFree, openAll) {
    // Nearest first; the building check runs only until one link is clear.
    var options = [];
    routes.edges.forEach(function (edge) {
      if (isClosed(edge, stepFree, openAll) || (edge[2] && edge[2].indoor)) return;
      var a = routes.nodes[edge[0]].xy, b = routes.nodes[edge[1]].xy;
      var s = project(point, a, b);
      var d = metres(point, s.xy);
      if (d <= SNAP_MAX_M) options.push({ d: d, s: s, edge: edge, a: a, b: b });
    });
    options.sort(function (x, y) { return x.d - y.d; });
    var best = null;
    for (var i = 0; i < options.length && !best; i++) {
      if (!crossesBuilding(point, options[i].s.xy)) best = options[i];
    }
    if (!best || best.d > SNAP_MAX_M) return null;

    graph.addNode(id, { xy: best.s.xy, name: 'You' });
    var ends = [[best.edge[0], best.a], [best.edge[1], best.b]];
    // Split the link so the walk can leave the snapped point either way.
    graph.removeLink(graph.getLink(best.edge[0], best.edge[1]));
    ends.forEach(function (end) { graph.addLink(id, end[0], { m: metres(best.s.xy, end[1]) }); });
    return { xy: best.s.xy, offMetres: best.d };
  }

  // ---- destinations ---------------------------------------------------------

  /** A service point by key ({ key, name, parent, upstairs, ... }), or null. */
  function servicePoint(key) {
    var services = GSL.campus.services || {}, found = null;
    Object.keys(services).forEach(function (s) {
      services[s].points.forEach(function (p) { if (p.key === key) found = p; });
    });
    return found;
  }

  /** The target service point a door leads to, out of `keys`. */
  function pointVia(door, keys) {
    var key = (door.serves || []).filter(function (k) { return keys.indexOf(k) >= 0; })[0];
    return key ? servicePoint(key) : null;
  }

  /**
   * The doors that reach a target, from the routes data.
   * @returns {{doors: string[], reason?: string}} in step-free mode an empty
   *   list comes with a reason: 'steps' (every way in has steps) or 'unknown'
   */
  function doorsFor(routes, target, stepFree) {
    // Doors students are not meant to use never end a route.
    var ids = Object.keys(routes.nodes).filter(function (id) { return !routes.nodes[id].staffOnly; });
    function serves(n, key) { return (n.serves || []).indexOf(key) >= 0; }
    var direct = ids.filter(function (id) {
      var n = routes.nodes[id];
      if (target.svcKeys) return target.svcKeys.some(function (key) { return serves(n, key); });
      return target.svc ? serves(n, target.svc) : n.place === target.place || serves(n, target.place);
    });
    // A service point with no door of its own is reached through its building.
    if (target.svc && !direct.length) {
      direct = ids.filter(function (id) { return routes.nodes[id].place === target.parent && !routes.nodes[id].floor; });
    }

    /** The floor that has to be reached through this door. */
    function floorVia(id) {
      if (target.svcKeys || target.svc) {
        var point = pointVia(routes.nodes[id], target.svcKeys || [target.svc]) || servicePoint(target.svc);
        return point && point.upstairs ? 'upper' : 'ground';
      }
      return target.floor || 'ground';
    }
    // A door onto another floor (the first-floor walkway) only serves that floor.
    var normal = direct.filter(function (id) { var n = routes.nodes[id]; return !n.floor || n.floor === floorVia(id); });
    if (target.place && !target.svc) {
      // A door kept for particular rooms ("Finance Unit") is used for those
      // rooms only, unless the building has no other way in.
      var forRoom = normal.filter(function (id) { return (routes.nodes[id].rooms || []).indexOf(target.listing) >= 0; });
      var general = normal.filter(function (id) { return !routes.nodes[id].rooms; });
      normal = forRoom.length ? forRoom : general.length ? general : normal;
    }
    if (!stepFree) return { doors: normal };

    // Step-free: a confirmed step-free door that reaches the right floor
    // without stairs (the ground floor, or every floor for `reaches: 'all'`).
    var ok = direct.filter(function (id) {
      var n = routes.nodes[id];
      return doorStepFree(n) === true && (n.reaches === 'all' || (n.floor || 'ground') === floorVia(id));
    });
    if (ok.length) return { doors: ok };
    var stepped = direct.filter(function (id) { return doorStepFree(routes.nodes[id]) === false; });
    return { doors: [], reason: direct.length && stepped.length === direct.length ? 'steps' : 'unknown' };
  }

  // ---- naming: only places from the campus data -------------------------------

  function cap(text) { return text.charAt(0).toUpperCase() + text.slice(1); }

  /** "the Administration Block", but "The Dome" stays as it is. */
  function the(name) { return /^the /i.test(name) ? name : 'the ' + name; }

  var polygons = null;
  function placePolygons() {
    if (polygons) return polygons;
    var places = GSL.campus.places;
    polygons = Object.keys(places).filter(function (id) { return !places[id].restricted; }).map(function (id) {
      var poly = parseShape(places[id].shape);
      return { id: id, name: places[id].name, open: !!places[id].open, poly: poly, area: area(poly) };
    });
    return polygons;
  }

  function area(poly) {
    var sum = 0;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) sum += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]);
    return Math.abs(sum / 2);
  }

  // Open ground bigger than this (the Main Car Park) is too big to face or walk "beside".
  var BIG_OPEN = 20000;

  function polygonDistance(point, poly) {
    var inside = false, best = Infinity;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > point[1]) !== (yj > point[1]) && point[0] < (xj - xi) * (point[1] - yi) / (yj - yi) + xi) inside = !inside;
      var s = project(point, poly[j], poly[i]).xy;
      best = Math.min(best, Math.hypot(point[0] - s[0], point[1] - s[1]));
    }
    return inside ? 0 : best;
  }

  /**
   * A frame of reference for the first step. Either the first place the first
   * stretch points at ({ face: name }), or, when nothing is in line, the
   * building right beside it ({ side: 'left'|'right', name }). Never the place
   * being left, nor big open ground. null when there is nothing to go by.
   */
  function frameOfReference(start, next, leaving, avoid) {
    var dx = next[0] - start[0], dy = next[1] - start[1], len = Math.hypot(dx, dy);
    if (!len) return null;
    avoid = avoid || [];
    var ahead = placePolygons().filter(function (p) {
      return p.id !== leaving && !insidePolygon(start, p.poly) && !(p.open && p.area > BIG_OPEN);
    });
    var list = ahead.filter(function (p) { return avoid.indexOf(p.name) < 0; });
    // The first place in line is what the walker faces; if the step already
    // names it, don't look past it to something hidden behind.
    var blocked = false;
    for (var t = 6; t < 200 && !blocked; t += 4) {         // about 30 m ahead; further is no help
      var p = [start[0] + dx / len * t, start[1] + dy / len * t];
      for (var k = 0; k < ahead.length; k++) {
        if (!insidePolygon(p, ahead[k].poly)) continue;
        if (avoid.indexOf(ahead[k].name) < 0) return { face: ahead[k].name };
        blocked = true;
        break;
      }
    }
    var mid = [(start[0] + next[0]) / 2, (start[1] + next[1]) / 2], best = null;
    list.forEach(function (q) {
      var d = polygonDistance(mid, q.poly);
      if (d < 45 && (!best || d < best.d)) best = { d: d, q: q };
    });
    if (!best) return null;
    var c = best.q.poly.reduce(function (acc, pt) { return [acc[0] + pt[0] / best.q.poly.length, acc[1] + pt[1] / best.q.poly.length]; }, [0, 0]);
    // Plan y grows downward: a positive cross product puts the building on the right.
    var cross = dx * (c[1] - start[1]) - dy * (c[0] - start[0]);
    return { side: cross > 0 ? 'right' : 'left', name: best.q.name };
  }

  /**
   * The place running alongside a stretch from a to b (closest to its middle,
   * within about 6 m, and beside the whole stretch rather than ahead of it),
   * and which side it is on for someone walking from a to b. null if none.
   */
  function alongside(a, b, avoid) {
    var dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 40) return null;
    var mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], best = {};
    placePolygons().forEach(function (q) {
      if (avoid.indexOf(q.name) >= 0 || (q.open && q.area > BIG_OPEN)) return;
      var d = polygonDistance(mid, q.poly);
      if (!(d > 0 && d < 45)) return;
      // The place's nearest point to the middle of the stretch.
      var c = null, cd = Infinity;
      for (var i = 0, j = q.poly.length - 1; i < q.poly.length; j = i++) {
        var pr = project(mid, q.poly[j], q.poly[i]).xy, dd = Math.hypot(pr[0] - mid[0], pr[1] - mid[1]);
        if (dd < cd) { cd = dd; c = pr; }
      }
      // Beside, not ahead: that point must lie beside the stretch itself.
      var t = ((c[0] - a[0]) * dx + (c[1] - a[1]) * dy) / (len * len);
      if (t < 0.1 || t > 0.9) return;
      // Plan y grows downward: a positive cross product puts the place on the right.
      var side = dx * (c[1] - a[1]) - dy * (c[0] - a[0]) > 0 ? 'right' : 'left';
      if (!best[side] || d < best[side].d) best[side] = { d: d, name: q.name, side: side };
    });
    if (!best.left && !best.right) return null;
    // Something on each side: name both ("the Management Car Park on your left and ...").
    if (best.left && best.right) return { name: best.left.name, side: 'left and ' + the(best.right.name) + ' on your right' };
    return best.left || best.right;
  }

  // ---- step-by-step wording ---------------------------------------------------

  function roundTo5(m) { return Math.max(5, Math.round(m / 5) * 5); }

  /** The name a door goes by in a sentence: the place it serves, else its building. */
  function doorName(routes, id) {
    var n = routes.nodes[id] || {}, places = GSL.campus.places;
    var via = (n.serves || []).filter(function (k) { return places[k]; })[0];
    return via ? places[via].name : n.place && places[n.place] ? places[n.place].name : '';
  }

  /**
   * Plain-words steps for a path of node ids. A step ends where the walker has
   * to turn (35 degrees or more), where they go indoors, or at the destination.
   * Left and right come from the path's own geometry, so they hold however the
   * plan is rotated. Each step carries its own rounded distance `m`; callers
   * add those up for the total, so the total always equals the steps.
   * @param {Array} path the same points' plan positions (the first may be the
   *   walker's own snapped position, which is not a network point)
   * @param {string} destination the name to walk to, from the campus data
   * @param {object} [opt] { leadMetres: walk from the dot onto the path,
   *   leaving: the place id the walk starts from, endVia: the name of the
   *   ramp the route ends at when that is the way in (Disability Access Path) }
   * @returns {Array<{text:string, m:number}>} with .turns for spoken guidance
   */
  function stepsFor(routes, ids, path, destination, opt) {
    opt = opt || {};
    var legs = [], run = opt.leadMetres || 0, passing = '', runDir = null, through = null;
    var runFrom = path[0];      // where the current stretch began
    var longest = null;         // the stretch's longest straight piece, for what is alongside
    var turns = [];
    function angleBetween(v1, v2) {
      // Plan y grows downward, so a positive angle is a turn to the right.
      return Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1]) * 180 / Math.PI;
    }
    function pastText(towards) {
      return through ? ' through the walkway' + (through.stairs ? ', using its stairs' : '')
        : passing && passing !== towards ? ' past ' + the(passing) : '';
    }
    function reset() { run = 0; passing = ''; runDir = null; through = null; runFrom = null; longest = null; }

    for (var i = 1; i < ids.length; i++) {
      var a = path[i - 1], b = path[i];
      var tag = edgeTag(routes, ids[i - 1], ids[i]);
      if (tag.indoor) {
        // Going indoors (the first-floor walkway): finish the outdoor part at the door.
        var door = doorName(routes, ids[i - 1]);
        if (run > 0.5) legs.push({ kind: 'to', m: run, past: pastText(door), to: door });
        legs.push({ kind: 'indoor', m: metres(a, b), say: tag.say || 'the walkway', from: door, to: destination });
        reset();
        continue;
      }
      if (!runFrom) runFrom = a;
      if (!longest || Math.hypot(b[0] - a[0], b[1] - a[1]) > Math.hypot(longest[1][0] - longest[0][0], longest[1][1] - longest[0][1])) longest = [a, b];
      run += metres(a, b);
      if (tag.passage) through = through || tag;
      var last = i === ids.length - 1;
      var turn = '', verb = 'turn';
      if (!runDir) runDir = [b[0] - a[0], b[1] - a[1]];
      if (!last) {
        var c = path[i + 1];
        var v1 = [b[0] - a[0], b[1] - a[1]], v2 = [c[0] - b[0], c[1] - b[1]];
        var angle = angleBetween(v1, v2);
        var drift = angleBetween(runDir, v2);
        var nextIndoor = edgeTag(routes, ids[i], ids[i + 1]).indoor;
        if (nextIndoor) continue;                 // the indoor leg says what happens next
        if (Math.abs(angle) >= 35) turn = angle > 0 ? 'right' : 'left';
        // Several gentle bends that add up to a real change of direction.
        else if (Math.abs(drift) >= 40) { turn = drift > 0 ? 'right' : 'left'; verb = 'bear'; }
        // A turn a few steps from the start isn't worth a step of its own.
        if (turn && !legs.length && run < 8) { turn = ''; runDir = v2; }
        if (!turn) {
          // Walking straight past a building's door: worth naming once ("past the Canteen").
          var node = routes.nodes[ids[i]] || {};
          var name = node.kind === 'door' && node.place && GSL.campus.places[node.place] ? GSL.campus.places[node.place].name : '';
          var endPlace = (routes.nodes[ids[ids.length - 1]] || {}).place;
          if (name && !passing && name !== destination && node.place !== endPlace) passing = name;
          continue;
        }
      }
      if (last) { legs.push({ kind: 'end', m: run, past: pastText(destination), to: destination, via: opt.endVia, a0: runFrom, xy: b, seg: longest }); break; }
      var towards = headingFor(routes, ids, i, opt.building || destination);
      // Turning into a walkway through a building: name the walkway, not the building.
      var into = edgeTag(routes, ids[i], ids[i + 1]);
      var where = into.passage && into.say ? 'into ' + into.say : 'towards ' + the(towards);
      legs.push({ kind: 'turn', m: run, past: pastText(towards), verb: verb, turn: turn, where: where, xy: b, a0: runFrom, seg: longest });
      reset();
    }

    // The same turn twice in a row a few metres apart ("turn right towards the
    // Canteen", "turn right towards the Canteen") reads as one step.
    var merged = [];
    legs.forEach(function (leg) {
      var prev = merged[merged.length - 1];
      if (prev && prev.kind === 'turn' && leg.kind === 'turn' && prev.where === leg.where && prev.turn === leg.turn && leg.m < 25) {
        prev.again = { m: leg.m, verb: leg.verb };
        prev.xy2 = leg.xy;
        return;
      }
      merged.push(leg);
    });

    // A frame of reference for the first step: which way to face.
    // Never the same landmark twice in one step ("Face the Library ... then turn
    // left towards the Library"): the frame avoids the places the step names.
    var frame = null;
    if (merged.length && merged[0].kind !== 'indoor' && path.length > 1) {
      // (The place walked past may be the frame: the "past ..." words are dropped then.)
      var said = [merged[0].to, opt.building, merged[0].where].filter(Boolean).join(' | ');
      var used = placePolygons().map(function (p) { return p.name; }).filter(function (n) { return said.indexOf(n) >= 0; });
      frame = frameOfReference(path[0], path[1], opt.leaving, used);
    }
    // Long later stretches with nothing else to go by: what is alongside, and on which side.
    merged.forEach(function (leg, k) {
      if (!k || leg.past || leg.m < 25 || !leg.seg || (leg.kind !== 'turn' && leg.kind !== 'end')) return;
      var named = [leg.to, opt.building, leg.where].filter(Boolean).join(' | ');
      var avoid = placePolygons().map(function (p) { return p.name; }).filter(function (n) { return named.indexOf(n) >= 0; });
      var side = alongside(leg.seg[0], leg.seg[1], avoid);
      if (side) leg.past = ' with ' + the(side.name) + ' on your ' + side.side;
    });

    var framed = frame && (frame.face || frame.name);
    if (framed && merged[0].past === ' past ' + the(framed)) merged[0].past = '';

    var out = merged.map(function (leg, k) {
      var m = roundTo5(leg.m);
      var text;
      if (leg.kind === 'indoor') {
        text = 'Go in ' + (leg.from ? 'by ' + the(leg.from) + ' ' : '') + 'and take ' + leg.say + ' (' + roundTo5(leg.m) + ' m).';
      } else if (leg.kind === 'turn' && leg.again) {
        var m2 = roundTo5(leg.again.m);
        text = 'Walk ' + roundTo5(leg.m) + ' m' + leg.past + ', ' + leg.verb + ' ' + leg.turn + ', then after ' + m2 + ' m ' +
          leg.again.verb + ' ' + leg.turn + ' again ' + leg.where + '.';
        m = roundTo5(leg.m) + m2;
      } else if (leg.kind === 'turn') {
        text = 'Walk ' + m + ' m' + leg.past + ', then ' + leg.verb + ' ' + leg.turn + ' ' + leg.where + '.';
      } else if (leg.via && leg.via !== leg.to) {
        // Ending at the ramp: say it is the step-free way in, then what it leads to.
        text = 'Walk ' + m + ' m' + leg.past + ' to ' + the(leg.via) + ', the step-free way in to ' + the(leg.to) + '.';
      } else {
        text = 'Walk ' + m + ' m' + leg.past + ' to ' + the(leg.to) + '.';
      }
      if (leg.kind === 'turn') {
        turns.push({ xy: leg.xy, text: cap(leg.verb) + ' ' + leg.turn + ' ' + leg.where + '.' });
        if (leg.xy2) turns.push({ xy: leg.xy2, text: cap(leg.again.verb) + ' ' + leg.turn + ' again ' + leg.where + '.' });
      }
      return { text: text, m: m };
    });

    if (frame && out.length) {
      out[0].text = (frame.face ? 'Face ' + the(frame.face) + ' and w'
        : 'With ' + the(frame.name) + ' on your ' + frame.side + ', w') + out[0].text.slice(1);
    }
    out.turns = turns;
    return out;
  }

  /**
   * What a walker is heading for after the turn at ids[i]: the destination if
   * that's the next stop, else the building beside the next stretch (open
   * ground such as a car park only when no building is close).
   */
  function headingFor(routes, ids, i, destination) {
    if (i + 1 === ids.length - 1) return destination;
    var next = routes.nodes[ids[i + 1]] || {};
    // Never "towards" the building the walk started from: they've just left it.
    var origin = (routes.nodes[ids[0]] || {}).place;
    var left = origin && GSL.campus.places[origin] ? GSL.campus.places[origin].name : '';
    if (next.place && GSL.campus.places[next.place] && next.place !== origin) return GSL.campus.places[next.place].name;
    var best = null;
    placePolygons().forEach(function (p) {
      if (p.name === left) return;
      var d = polygonDistance(next.xy, p.poly) + (p.open ? 60 : 0);
      if (!best || d < best.d) best = { d: d, name: p.name };
    });
    return best ? best.name : destination;
  }

  // ---- the controller -------------------------------------------------------

  function init(o) {
    var routes = GSL.campus.routes;
    var places = GSL.campus.places;
    var NS = 'http://www.w3.org/2000/svg';

    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'route-line');
    svg.setAttribute('viewBox', '0 0 ' + plan.width + ' ' + plan.height);
    svg.setAttribute('aria-hidden', 'true');
    svg.style.display = 'none';
    svg.innerHTML = '<polyline class="casing"/><polyline class="path"/><polyline class="lead"/>' +
      '<g class="start-mark"><circle r="11"/><circle class="core" r="4"/></g>' +
      '<g class="end-mark"><circle class="goal-ring" r="16"/><circle class="goal" r="10"/><circle class="core" r="3.5"/></g>';
    o.layer.appendChild(svg);
    var casing = svg.querySelector('.casing');
    var line = svg.querySelector('.path');
    var lead = svg.querySelector('.lead');
    var startMark = svg.querySelector('.start-mark');
    var endMark = svg.querySelector('.end-mark');
    var startTag = document.createElement('span');
    startTag.className = 'route-tag start';
    startTag.textContent = 'Start';
    var endTag = document.createElement('span');
    endTag.className = 'route-tag end';
    [startTag, endTag].forEach(function (tag) { tag.hidden = true; tag.setAttribute('aria-hidden', 'true'); o.layer.appendChild(tag); });

    /** Put "Start" and "Destination" right beside their markers. */
    function placeTags(a, b, live, name) {
      function at(tag, xy) { tag.style.left = (xy[0] / plan.width * 100) + '%'; tag.style.top = (xy[1] / plan.height * 100) + '%'; tag.hidden = false; }
      if (live) startTag.hidden = true; else at(startTag, a);
      endTag.textContent = 'Destination';
      endTag.title = txt(name);
      endTag.classList.toggle('urgent', !!(active && active.urgent));
      at(endTag, b);
    }

    var active = null;      // { target, label, room, listing, place, urgent }
    var current = null;     // last computed route
    var lastRun = 0;
    var pending = null;     // timer for a fix that arrived inside the throttle gap
    var stepFree = false;   // only confirmed step-free links and doors
    // Who switched it on: 'user' (ticked the box: kept until they untick it) or
    // 'chat' (asked for in a message: that answer only, reset by the next
    // unrelated question or when the directions are closed).
    var stepFreeSource = '';
    var startPick = DEFAULT_START;   // where to start from when there is no live position
    var startSource = '';   // 'chat' when the assistant set From from the walker's message
    var stepsOpen = false;  // keep the step list open across refreshes

    function pts(list) { return list.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }

    function esc(text) { return GSL.map.esc(text); }

    function say(html, mode) {
      o.bar.hidden = !html;
      o.bar.className = 'route-bar' + (mode ? ' ' + mode : '');
      o.bar.innerHTML = html ? html + '<button type="button" class="route-clear" aria-label="Close directions">' + icon('CLOSE') + '</button>' : '';
    }

    // A short spoken summary when the route changes, instead of re-reading the
    // whole card on every position update.
    var live = document.getElementById('routeLive');
    var lastSaid = '';
    function announce(text) {
      if (!live || text === lastSaid) return;
      lastSaid = text;
      live.textContent = text;
    }

    function hideLine() {
      svg.style.display = 'none'; current = null;
      startTag.hidden = endTag.hidden = true;
      if (o.onRoute) o.onRoute(null);
    }

    /**
     * The places a walker can say they are starting from: every building with
     * a door on the network (not an indoor one), listed by its name from the
     * campus data, each mapped to its first point.
     */
    var startChoices = [];
    Object.keys(routes.nodes).forEach(function (id) {
      var node = routes.nodes[id], place = node.place;
      if (!place || !places[place] || node.staffOnly || node.indoor) return;
      if (startChoices.some(function (c) { return c.place === place; })) return;
      startChoices.push({ place: place, node: id, name: places[place].name });
    });
    startChoices.sort(function (a, b) { return a.name.localeCompare(b.name); });

    function startName() {
      var node = routes.nodes[startPick];
      return node && places[node.place] ? places[node.place].name : '';
    }

    function startPicker() {
      var pickedPlace = routes.nodes[startPick].place;
      return '<label class="r-opt r-from">From <select class="r-from-pick" aria-label="Where you are starting from">' +
        startChoices.map(function (c) {
          return '<option value="' + esc(c.node) + '"' + (c.place === pickedPlace ? ' selected' : '') + '>' + esc(c.name) + '</option>';
        }).join('') + '</select></label>' +
        (startSource === 'chat' ? '<span class="r-src">from your message</span>' : '');
    }

    function stepFreeBox() {
      return '<label class="r-opt"><input type="checkbox" class="r-stepfree"' + (stepFree ? ' checked' : '') + '> Step-free</label>' +
        (stepFree && stepFreeSource === 'chat' ? '<span class="r-src">Step-free on (from your message)</span>' : '');
    }

    function setStepFreeState(on, source) {
      stepFree = !!on;
      stepFreeSource = stepFree ? (source || 'user') : '';
    }

    function optionsRow(live) {
      return '<span class="r-opts">' + (live ? '<span class="r-opt">From <b>your location</b></span>' : startPicker()) +
        stepFreeBox() + voiceBox() + '</span>';
    }

    /** The live dot if there is one, otherwise the building picked in From. */
    function startPoint() {
      var here = o.locator && o.locator.position();
      if (here) return { xy: [here.x, here.y], live: true };
      return { xy: routes.nodes[startPick].xy, live: false, id: startPick };
    }

    /** Doors a walk from a picked building may leave by. */
    function exitsOf(placeId, fallback) {
      var list = Object.keys(routes.nodes).filter(function (n) {
        var node = routes.nodes[n];
        return node.place === placeId && (node.kind === 'door' || node.kind === 'gate') && !node.staffOnly && !node.indoor &&
          (!stepFree || doorStepFree(node) === true);
      });
      return list.length || stepFree ? list : [fallback];
    }

    /**
     * Find the shortest route to a target.
     * @param {object} act    the request, as made by targetFor()
     * @param {string[]} doors  the doors that may end it
     * @param {boolean} openAll  pretend closed links are open (to tell the walker
     *   what a closure is costing them)
     * @returns {object|null} { best, start, snapped } or { noExit: true } or null
     */
    function solve(act, doors, openAll) {
      var graph = buildGraph(routes, stepFree, openAll);
      var start = startPoint();
      var startId = start.id;
      var snapped = null;

      var inBuilding = start.live ? buildingDoorsAt(start.xy) : null;
      if (inBuilding) {
        // Inside a building: walk to any of its own entrances, never out through a wall.
        graph.addNode('@start', { xy: start.xy, name: 'You' });
        inBuilding.forEach(function (doorId) {
          graph.addLink('@start', doorId, { m: metres(start.xy, routes.nodes[doorId].xy) });
        });
        snapped = { xy: start.xy, offMetres: 0 };
        startId = '@start';
      } else if (start.live) {
        snapped = snap(graph, routes, start.xy, '@start', stepFree, openAll);
        if (snapped) {
          startId = '@start';
        } else {
          // On campus but too far from any path: fall back to the picked building.
          start = { xy: routes.nodes[startPick].xy, live: false, id: startPick, farAway: true };
          startId = startPick;
        }
      }

      // Starting from a building picked by name: we don't know which door the
      // walker is at, so leave by whichever of its entrances gives the shortest walk.
      var starts = [startId];
      if (startId !== '@start') {
        var startPlace = routes.nodes[startId].place;
        if (startPlace) starts = exitsOf(startPlace, startId);
        if (!starts.length) return { noExit: true, start: start };
      }

      var finder = ngraphPath.aStar(graph, { distance: function (a, b, link) { return link.data.m; } });
      var best = null;
      starts.forEach(function (from) {
        doors.forEach(function (doorId) {
          var found = from === doorId ? [graph.getNode(from)] : finder.find(from, doorId);
          if (!found.length) return;
          found.reverse();                                     // ngraph returns goal-first
          var path = found.map(function (n) { return n.data.xy; });
          var m = lineLength(path) + (snapped ? snapped.offMetres : 0);
          var cost = m + stairsCost(act, routes.nodes[doorId], start);
          if (!best || cost < best.cost) best = { m: m, cost: cost, path: path, ids: found.map(function (n) { return n.id; }), door: doorId, from: from };
        });
      });
      if (best && !start.live && best.from !== start.id) start = Object.assign({}, start, { id: best.from, xy: routes.nodes[best.from].xy });
      return best ? { best: best, start: start, snapped: snapped } : null;
    }

    /**
     * Extra cost of choosing an upstairs point when looking for the nearest of
     * several: none if the walker is already in (or starting from) its building.
     */
    function stairsCost(act, door, start) {
      if (!act.target.svcKeys) return 0;
      var point = pointVia(door, act.target.svcKeys);
      if (!point || !(point.upstairs || point.indoor)) return 0;
      var building = places[point.parent];
      var inside = start.live
        ? building && insidePolygon(start.xy, parseShape(building.shape))
        : start.id && routes.nodes[start.id].place === point.parent;
      return inside ? 0 : (point.upstairs ? UPSTAIRS_EXTRA_M : INDOOR_EXTRA_M);
    }

    /** The student entrances of the building a point is inside, or null. */
    function buildingDoorsAt(xy) {
      var list = obstacles();
      for (var i = 0; i < list.length; i++) {
        if (!insidePolygon(xy, list[i].poly)) continue;
        var id = list[i].id;
        var doors = Object.keys(routes.nodes).filter(function (n) {
          var node = routes.nodes[n];
          return node.place === id && node.kind === 'door' && !node.staffOnly && !node.indoor && (!stepFree || doorStepFree(node) === true);
        });
        return doors.length ? doors : null;
      }
      return null;
    }

    /** Notes of the closed links a path would have used, for "avoiding ..." */
    function closuresOn(ids) {
      var notes = [];
      routes.edges.forEach(function (edge) {
        if (!(edge[2] && edge[2].blocked)) return;
        for (var i = 1; i < ids.length; i++) {
          if ((ids[i - 1] === edge[0] && ids[i] === edge[1]) || (ids[i - 1] === edge[1] && ids[i] === edge[0])) {
            notes.push(edge[2].note || 'a closed path');
          }
        }
      });
      return notes;
    }

    /** The name a route ends at: the service point or building, from the data. */
    function destinationName(act, doorId) {
      var door = routes.nodes[doorId];
      if (act.target.svcKeys || act.target.svc) {
        var keys = act.target.svcKeys || [act.target.svc];
        var point = pointVia(door, keys) || servicePoint(keys[0]);
        if (point) return point.name;
      }
      return places[act.place || door.place].name;
    }

    /** A request ({ place, room } / { svc, parent, label } / { nearestOf }) as a target. */
    function targetFor(request) {
      if (request.nearestOf) {
        var group = GSL.campus.services[request.nearestOf];
        if (!group) return { error: 'That service isn’t on this map.' };
        return {
          target: { svcKeys: group.points.map(function (point) { return point.key; }) },
          label: request.label || 'Nearest ' + group.name.toLowerCase(), room: '', nearest: true, service: request.nearestOf
        };
      }
      var place = request.svc ? request.parent : request.place;
      var info = places[place];
      if (!info) return { error: 'That place isn’t on this map.' };
      if (info.hazard) return { error: info.name + ' is a hazard, not somewhere to go. Access is restricted.', hazard: true };
      if (info.restricted) return { error: 'Students don’t have access to ' + info.name + '.', restricted: true };
      var comma = request.room ? request.room.indexOf(',') : -1;
      var listing = request.room ? (comma > 0 ? request.room.slice(0, comma) : request.room) : '';
      var room = comma > 0 ? request.room.slice(comma + 1).trim() : '';
      return {
        target: request.svc ? { svc: request.svc, parent: place } : { place: place, listing: listing, floor: floorOf(room) },
        label: request.svc ? (request.label || info.name) : (listing || info.name),
        sub: request.svc || listing ? info.name : '',
        room: room, listing: listing, place: place
      };
    }

    /** What to call the destination in a sentence when no route is found. */
    function plainName(act) {
      return act.nearest ? act.label.replace(/^nearest /i, 'the nearest ') : the(act.label);
    }

    /**
     * Work out a route without drawing it.
     * @returns {object} { ok:true, best, start, snapped, total, minutes, steps, ... }
     *   or { ok:false, kind, text } with kind 'steps' | 'unknown' | 'no-exit' | 'none' | 'unmapped'
     */
    function routeFor(act) {
      var found = doorsFor(routes, act.target, stepFree);
      var name = plainName(act);
      if (!found.doors.length) {
        if (!stepFree) return { ok: false, kind: 'unmapped', text: 'Directions to ' + name + ' aren’t mapped yet.' };
        return found.reason === 'steps'
          ? { ok: false, kind: 'steps', text: 'No step-free route to ' + name + ': there are steps at the entrance. Please ask at the Main Entrance.' }
          : { ok: false, kind: 'unknown', text: 'No confirmed step-free route to ' + name + '. Please ask at the Main Entrance.' };
      }
      var result = solve(act, found.doors, false);
      if (result && result.noExit) {
        return { ok: false, kind: 'no-exit', text: 'No confirmed step-free route from ' + the(startName()) + ' to ' + name + '. Please ask at the Main Entrance.' };
      }
      if (!result) {
        return stepFree
          ? { ok: false, kind: 'unknown', text: 'No confirmed step-free route to ' + name + '. Please ask at the Main Entrance.' }
          : { ok: false, kind: 'none', text: 'No open path to ' + name + ' right now.' };
      }
      var best = result.best, start = result.start;
      var destination = destinationName(act, best.door);
      var arrived = best.m <= ARRIVED_M && (start.live || best.m < 3);
      var leaving = !start.live && routes.nodes[start.id] ? routes.nodes[start.id].place : '';
      var endDoor = routes.nodes[best.door];
      var endVia = endDoor.step === 'ramp' && stepFree ? (endDoor.serves || []).filter(function (k) { return places[k]; })[0] : '';
      var endName = act.listing && !act.target.svc ? act.listing + ' in ' + the(destination) : destination;
      var steps = arrived ? [] : stepsFor(routes, best.ids, best.path, endName,
        { leadMetres: result.snapped ? result.snapped.offMetres : 0, leaving: leaving, endVia: endVia ? places[endVia].name : '', building: destination });
      // The total is the sum of the steps as shown, so they always agree.
      var total = steps.length ? steps.reduce(function (sum, s) { return sum + s.m; }, 0) : Math.round(best.m);
      var access = accessNote(act, endDoor);
      return Object.assign(result, {
        ok: true, destination: destination, arrived: arrived, steps: steps, total: total,
        minutes: Math.max(1, Math.round(total / WALK_M_PER_MIN)), note: access.text, noteKind: access.kind,
        upstairs: access.upstairs, point: access.point
      });
    }

    /**
     * How the walker gets in, in one line, from the door the route ends at and
     * the floor of what they're going to. Both the directions card and the
     * assistant's lists use this, so the two can never disagree.
     * @returns {{text:string, kind:string, upstairs:boolean, point:object|null}}
     *   kind 'ok' (confirmed step-free), 'note', or '' (nothing to say). (Not 'info':
     *   that is the place card's class, and it made this line a floating card.)
     */
    function accessNote(act, door) {
      var keys = act.target.svcKeys || (act.target.svc ? [act.target.svc] : []);
      var point = keys.length ? pointVia(door, keys) || servicePoint(keys[0]) : null;
      var upstairs = !!(point && point.upstairs) || !!(act.target.floor && act.target.floor !== 'ground');
      var via = (door.serves || []).filter(function (key) { return places[key]; })[0];
      var viaName = via ? the(places[via].name) : '';
      var text = '', kind = '';
      if (stepFree) {
        kind = 'ok';
        text = 'Step-free route' + (door.step === 'ramp' && via ? ', in by ' + viaName : door.step === 'ramp' ? ', using the ramp' : '') +
          (upstairs && door.reaches === 'all' ? '. The upper floors are reached without stairs from there.' : '.');
      } else if (upstairs && point) {
        kind = 'note';
        text = door.reaches === 'all' && via
          ? 'Upstairs: by the stairs inside, or without stairs from ' + viaName + '.'
          : 'Upstairs: take the stairs inside.';
      } else if (doorStepFree(door) === false) {
        kind = 'note';
        text = 'There are steps at this entrance.';
      } else if (point && point.indoor && places[point.parent]) {
        kind = 'note';
        text = 'Ground floor, inside ' + the(places[point.parent].name) + '.';
      }
      return { text: text, kind: kind, upstairs: upstairs, point: point };
    }

    /** Work out and show the route; returns a short summary for callers. */
    function compute(rerouted) {
      if (!active) return null;
      lastRun = Date.now();
      var r = routeFor(active);
      if (!r.ok) return fail(r);

      var best = r.best, start = r.start, snapped = r.snapped;
      var door = routes.nodes[best.door];

      // If a closed link is costing the walker a detour, say so and why.
      var detour = '';
      var anyClosed = routes.edges.some(function (edge) { return edge[2] && edge[2].blocked; });
      if (anyClosed) {
        var open = solve(active, doorsFor(routes, active.target, stepFree).doors, true);
        if (open && open.best && open.best.m < best.m - 5) {
          var why = closuresOn(open.best.ids);
          detour = '<span class="r-draft">Avoiding ' + esc(why.length ? why.join(', ') : 'a closed path') +
            ' (+' + Math.round(best.m - open.best.m) + ' m).</span>';
        }
      }

      current = { path: best.path, ids: best.ids, door: best.door, lead: snapped ? [start.xy, snapped.xy] : null, stepFree: stepFree };
      casing.setAttribute('points', pts(best.path));
      line.setAttribute('points', pts(best.path));
      // A short dashed lead from the dot to the path it was snapped onto.
      lead.setAttribute('points', snapped ? pts([start.xy, snapped.xy]) : '');
      var end = best.path[best.path.length - 1];
      endMark.setAttribute('transform', 'translate(' + end[0].toFixed(1) + ' ' + end[1].toFixed(1) + ')');
      var s0 = best.path[0];
      startMark.setAttribute('transform', 'translate(' + s0[0].toFixed(1) + ' ' + s0[1].toFixed(1) + ')');
      startMark.style.display = start.live ? 'none' : '';     // the blue dot is the start when live
      svg.classList.toggle('urgent', !!active.urgent);
      svg.style.display = '';
      if (o.onRoute) o.onRoute(best.path.concat(snapped ? [start.xy] : []));

      var point = r.point;

      // Access, in one line that is always there (so the controls below don't jump).
      var access = r.note
        ? '<span class="r-access ' + r.noteKind + '">' + (r.noteKind === 'ok' ? icon('CHECK') : '') + esc(r.note) + '</span>'
        : '<span class="r-access blank" aria-hidden="true">&nbsp;</span>';
      var inside = active.listing && active.room
        ? '<span class="r-in">' + esc(active.listing) + ': ' + esc(roomPhrase(active.room)) + '</span>' : '';
      var list = r.steps;
      var steps = list.length
        ? '<details class="r-steps"' + (stepsOpen ? ' open' : '') + '><summary>Steps (' + list.length + ')</summary><ol>' +
          list.map(function (t) { return '<li>' + esc(t.text) + '</li>'; }).join('') + '</ol>' +
          (routes.status === 'draft' ? '<p class="r-draft">' + esc(routes.note) + '</p>' : '') + '</details>' : '';

      var heading = active.nearest ? active.label + ': ' + r.destination : active.label;
      var sub = active.nearest && point ? 'in ' + places[point.parent].name : active.sub ? 'in ' + active.sub : '';
      // One line: name (and building), distance and time.
      var body = r.arrived
        ? '<span class="r-head"><b class="r-name">You&rsquo;re at ' + esc(the(r.destination)) + '.</b></span>' + inside
        : '<span class="r-head"><b class="r-name" title="' + esc(heading + (sub ? ' ' + sub : '')) + '">' + esc(heading) +
          (sub ? ' <small>' + esc(sub) + '</small>' : '') + '</b>' +
          '<span class="r-meta">' + r.total + ' m &middot; ' + r.minutes + ' min</span></span>' +
          access + inside + steps;

      say((rerouted ? '<span class="r-flag">Re-routed</span>' : '') + body + optionsRow(start.live) + detour +
        (start.farAway ? '<span class="r-draft">You&rsquo;re too far from the paths to start from here, so this starts from the place picked in From.</span>' : ''),
        active.urgent ? 'urgent' : '');
      placeTags(best.path[0], end, start.live, r.destination);
      // What to call it in a sentence: the listing when there is one ("the Bookshop in the Southern Student Services").
      var spoken = active.listing ? the(active.listing) + ' in ' + the(r.destination) : the(r.destination);
      announce(r.arrived ? 'You are at ' + spoken + '.'
        : (stepFree ? 'Step-free route' : 'Directions') + ' to ' + spoken + ': ' + r.total + ' metres, about ' + r.minutes + ' minute walk.' +
          (rerouted ? ' Re-routed.' : ''));
      guide({
        arrived: r.arrived, rerouted: rerouted, live: start.live, here: start.xy, spoken: spoken,
        metres: r.total, minutes: r.minutes, steps: list, upstairs: !!(point && point.upstairs)
      });
      var fromPlace = !start.live && routes.nodes[start.id] && places[routes.nodes[start.id].place];
      return { ok: true, metres: r.total, minutes: r.minutes, destination: r.destination, spoken: spoken, arrived: r.arrived,
        live: start.live, from: fromPlace ? fromPlace.name : '', stepFree: stepFree, stepFreeSource: stepFreeSource, note: r.note,
        steps: list.map(function (t) { return t.text; }), stepMetres: list.map(function (t) { return t.m; }) };
    }

    /** "left" -> "on the left of the block"; "ground floor" -> "on the ground floor". */
    function roomPhrase(room) {
      var d = GSL.search.placeDetail(room);
      return /^(on the (left|right)|in the centre)$/.test(d) ? d + ' of the block' : d;
    }

    function fail(r) {
      hideLine();
      announce(r.text);
      var stepsBtn = stepFree && r.kind !== 'unmapped'
        ? '<span class="r-acts"><button type="button" class="r-act r-with-steps">Show the route with steps</button></span>' : '';
      say('<span class="r-head"><b>' + esc(active.label) + '</b></span>' +
        '<span class="r-access no">' + icon('WARN') + esc(r.text) + '</span>' + stepsBtn +
        optionsRow(!!(o.locator && o.locator.position())), 'warn');
      return { ok: false, kind: r.kind, text: r.text, stepFree: stepFree };
    }

    // ---- spoken guidance (the device's own text-to-speech, no AI) ---------------

    var TURN_NEAR_M = 12;   // say a turn when the walker is this close to it
    var heard = null;       // what has been said for the current route

    // Off unless the walker ticked "Speak directions" (remembered in gsl-voice-guide).
    function voiceOn() { return !!(GSL.voice && GSL.voice.canSpeak && GSL.voice.pref('guide')); }

    function voiceBox() {
      if (!(GSL.voice && GSL.voice.canSpeak)) return '';
      return '<label class="r-opt"><input type="checkbox" class="r-voice"' + (voiceOn() ? ' checked' : '') + '> Speak directions</label>';
    }

    /** Say what's new: the route when it starts, each turn as it comes, re-routes, arrival. */
    function guide(g) {
      if (!voiceOn() || !heard) return;
      var v = GSL.voice;
      if (g.arrived) {
        if (!heard.arrived) { heard.arrived = true; v.say('You have arrived at ' + g.spoken + '.' + (g.upstairs ? ' It is upstairs.' : ''), { interrupt: true }); }
        return;
      }
      heard.arrived = false;
      var first = g.steps[0] ? g.steps[0].text : '';
      if (!heard.started) {
        heard.started = true;
        v.say('Directions to ' + g.spoken + '. ' + g.metres + ' m, about ' + g.minutes + ' min. ' + first + (g.upstairs ? ' It is upstairs.' : ''));
        return;
      }
      if (g.rerouted) {
        heard.turns = {};
        v.say('Re-routed. ' + g.metres + ' m to go. ' + first, { interrupt: true });
        return;
      }
      if (!g.live) return;
      (g.steps.turns || []).some(function (t) {
        var key = Math.round(t.xy[0]) + ',' + Math.round(t.xy[1]);
        if (heard.turns[key] || metres(g.here, t.xy) > TURN_NEAR_M) return false;
        heard.turns[key] = true;
        v.say(t.text, { interrupt: true });
        return true;
      });
    }

    /** Point From at a building (by place id). Returns its name, or '' if it has no door. */
    function setStart(placeId, source) {
      var choice = startChoices.filter(function (c) { return c.place === placeId; })[0];
      if (!choice) return '';
      startPick = choice.node;
      startSource = source || '';
      return choice.name;
    }

    /**
     * Ask for directions.
     * @param {{place?:string, room?:string, svc?:string, parent?:string, label?:string, nearestOf?:string}} request
     *   a building (optionally one listing in it), a service point (svc +
     *   the building it is in as `parent`, and its name as `label`), or the
     *   closest of a kind of service (nearestOf: a key of GSL.campus.services)
     * @param {{from?:string, source?:string, urgent?:boolean, stepFree?:boolean}} [opt]
     *   from: start at this place (by id) when there is no live position;
     *   source 'chat' shows "from your message" beside From; urgent styles the
     *   route for an emergency; stepFree switches Step-free on or off first
     *   (stepFreeSource 'chat' when a message asked for it: that answer only)
     */
    function to(request, opt) {
      opt = opt || {};
      var made = targetFor(request);
      if (made.error) {
        // Refusals are said by whoever asked (the assistant puts them in the chat).
        return { ok: false, kind: made.hazard ? 'hazard' : made.restricted ? 'restricted' : 'missing', text: made.error };
      }
      if (opt.from) setStart(opt.from, opt.source);
      if (opt.stepFree !== undefined) setStepFreeState(opt.stepFree, opt.stepFreeSource);
      heard = { started: false, arrived: false, turns: {} };
      active = Object.assign(made, { urgent: !!opt.urgent });
      return compute(false);
    }

    /**
     * Distance to a request from the current start (or `opt.from`), nothing drawn.
     * @returns {{ok:boolean, metres?:number, destination?:string, kind?:string, text?:string}}
     */
    function measure(request, opt) {
      opt = opt || {};
      var made = targetFor(request);
      if (made.error) return { ok: false, text: made.error };
      var keepPick = startPick, keepSF = stepFree;
      if (opt.from) {
        var choice = startChoices.filter(function (c) { return c.place === opt.from; })[0];
        if (choice) startPick = choice.node;
      }
      if (opt.stepFree !== undefined) stepFree = !!opt.stepFree;
      var r = routeFor(made);
      startPick = keepPick; stepFree = keepSF;
      return r.ok
        ? { ok: true, metres: r.total, minutes: r.minutes, destination: r.destination, note: r.note, noteKind: r.noteKind, upstairs: r.upstairs,
            arrived: r.arrived, steps: r.steps.map(function (t) { return t.text; }) }
        : { ok: false, kind: r.kind, text: r.text };
    }

    /**
     * Every point of a service (the washrooms), ranked the way "nearest"
     * routes: the recommended one first, then by distance. With Step-free on,
     * only points with a confirmed step-free route are ranked. The assistant's
     * list and the Washrooms sheet both use this, so they always agree.
     * @returns {{ok:boolean, recommended:string|null, label:string, stepFree:boolean,
     *   items:Array<{point:object, ok:boolean, metres?:number, note?:string, text?:string}>, from:string, live:boolean}}
     */
    function rankService(key, opt) {
      opt = opt || {};
      var group = GSL.campus.services[key];
      var near = measure({ nearestOf: key }, opt);
      var items = group.points.map(function (p) {
        var m = measure({ svc: p.key, parent: p.parent, label: p.name }, opt);
        return { point: p, ok: m.ok, metres: m.metres, note: m.note, text: m.text, arrived: m.arrived };
      });
      var rec = near.ok ? near.destination : null;
      items.sort(function (a, b) {
        return (a.point.name === rec ? -1 : b.point.name === rec ? 1 : 0) || (a.ok ? a.metres : 1e9) - (b.ok ? b.metres : 1e9);
      });
      var shortest = Math.min.apply(null, items.filter(function (x) { return x.ok; }).map(function (x) { return x.metres; }));
      var sf = opt.stepFree !== undefined ? !!opt.stepFree : stepFree;
      var from = opt.from ? (startChoices.filter(function (c) { return c.place === opt.from; })[0] || {}).name : startName();
      return {
        ok: near.ok, recommended: rec, stepFree: sf, items: items, text: near.text,
        label: sf ? 'Nearest step-free' : near.ok && near.metres <= shortest ? 'Nearest' : 'Best option',
        from: from || '', live: !!(o.locator && o.locator.position())
      };
    }

    /**
     * Close the directions: line, card and voice. From goes back to the Main
     * Entrance (it was only for this route). Step-free stays as the walker set it
     * and shows on the next card.
     */
    function clear() {
      if (heard && voiceOn()) GSL.voice.quiet();
      heard = null;
      active = null;
      startPick = DEFAULT_START;
      startSource = '';
      if (stepFreeSource === 'chat') setStepFreeState(false);     // a message's Step-free was for that route only
      if (pending) { clearTimeout(pending); pending = null; }
      hideLine(); say('');
      announce('Directions closed.');
      if (o.onClear) o.onClear();
    }

    /**
     * A new position fix: recompute, and say so when the walker left the line.
     * Fixes arriving too soon are not dropped: the latest one is applied as soon
     * as the gap has passed, so a walker who stops at the door still sees it.
     */
    function update() {
      if (!active) return;
      var wait = MIN_GAP_MS - (Date.now() - lastRun);
      if (wait > 0) {
        if (!pending) pending = setTimeout(function () { pending = null; update(); }, wait);
        return;
      }
      var here = o.locator && o.locator.position();
      var left = !!(here && current && distanceToLine([here.x, here.y], current.path) > OFF_ROUTE_M);
      compute(left);
    }

    o.bar.addEventListener('click', function (event) {
      if (event.target.closest('.route-clear')) clear();
      else if (event.target.closest('.r-with-steps')) { setStepFreeState(false); compute(false); }
    });
    o.bar.addEventListener('change', function (event) {
      if (event.target.classList.contains('r-stepfree')) { setStepFreeState(event.target.checked, 'user'); compute(false); }
      else if (event.target.classList.contains('r-from-pick')) { startPick = event.target.value; startSource = ''; compute(false); }
      else if (event.target.classList.contains('r-voice')) {
        GSL.voice.pref('guide', event.target.checked);
        if (event.target.checked) { heard = { started: false, arrived: false, turns: {} }; compute(false); }
        else GSL.voice.quiet();
      }
      // Keep keyboard focus on the control that was just used after the card redraws.
      var cls = event.target.className.split(' ')[0];
      var again = cls && o.bar.querySelector('.' + cls);
      if (again) again.focus();
    });
    // <details> toggle events don't bubble, so listen on the way down.
    o.bar.addEventListener('toggle', function (event) {
      if (event.target.classList && event.target.classList.contains('r-steps')) stepsOpen = event.target.open;
    }, true);

    return {
      to: to, clear: clear, update: update, measure: measure, rankService: rankService,
      /** The route on screen: { path, ids, door, lead, stepFree } (lead: dot to path; ids: network points), or null. */
      current: function () { return current; },
      /** Where to start without a live position: a network point id. */
      startFrom: function (id) { if (routes.nodes[id]) { startPick = id; startSource = ''; } },
      /** "I'm at the Canteen": start routes there. Returns the place's name, or '' if it has no door. */
      startAtPlace: function (placeId, source) {
        var name = setStart(placeId, source);
        if (name && active && !(o.locator && o.locator.position())) compute(false);
        return name;
      },
      /** The name of the building From is set to, and whether a live position is used instead. */
      start: function () { return { name: startName(), live: !!(o.locator && o.locator.position()), source: startSource }; },
      /** The destination being shown, or null. */
      showing: function () { return active ? { label: active.label, request: active } : null; },
      /** Switch Step-free; source 'user' (default) or 'chat'. Recomputes the route on screen. */
      setStepFree: function (on, source) { setStepFreeState(on, source); if (active) return compute(false); return null; },
      stepFree: function () { return stepFree; },
      stepFreeSource: function () { return stepFreeSource; },
      /** The next unrelated question: drop a Step-free that only a message asked for. */
      dropMessageStepFree: function () {
        if (stepFreeSource !== 'chat') return null;
        setStepFreeState(false);
        return active ? compute(false) : null;
      },
      /** Every place From can be set to: [{ place, name }]. */
      startChoices: function () { return startChoices.map(function (c) { return { place: c.place, name: c.name }; }); }
    };
  }

  GSL.route = {
    init: init, crossesBuilding: crossesBuilding, edgeCrosses: edgeCrosses, edgeCrossings: edgeCrossings,
    _floorOf: floorOf, _doorsFor: doorsFor
  };
}(window.GSL));
