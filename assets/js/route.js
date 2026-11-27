/**
 * route.js — walking directions across the campus's outdoor paths.
 *
 * Needs GSL.geo (for real distances), GSL.campus (places, services, routes)
 * and the self-hosted ngraph libraries (assets/vendor/).
 *
 *   var router = GSL.route.init({ layer, bar, locator });
 *   router.to({ place: 'administration-block', room: 'Registry, ground floor' });
 *   router.to({ svc: 'wc-main' });          // a clinic / washroom point
 *   router.update(fix);                     // call on every position fix
 *   router.clear();
 *
 * Where a route starts: the live blue dot (snapped to the nearest path), or,
 * with no position, a door the walker picks (the main gate until they do).
 * "Step-free" prefers ramp entrances and skips any link tagged `stairs`.
 *
 * Wording only ever names buildings and places from the campus data ("the
 * Administration Block"), never the network's own door or path labels, which
 * are working names for editing and not confirmed on site.
 *
 * The line only covers outdoor paths up to the building. Inside a building the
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

  var plan = GSL.campus.plan;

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

  // ---- the graph ------------------------------------------------------------

  /**
   * A fresh graph each time (it is tiny), so closing or reopening a link in
   * the data takes effect on the next route. Links marked blocked are left out.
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

  /** A link walkers can't use: closed, or (in step-free mode) tagged as stairs. */
  function isClosed(edge, stepFree, openAll) {
    var tag = edge[2] || {};
    return !!((tag.blocked && !openAll) || (stepFree && tag.stairs));
  }

  // ---- buildings a line must not cut through ---------------------------------

  var obstacleList = null;
  /** Every place that isn't open ground, as polygons in plan space. */
  function obstacles() {
    if (obstacleList) return obstacleList;
    var places = GSL.campus.places;
    obstacleList = Object.keys(places).filter(function (id) { return !places[id].open; }).map(function (id) {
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
   * The building a straight line from a to b cuts through, or null. Grazing an
   * edge (within a few plan units, the outlines are hand-drawn) doesn't count,
   * nor does a building that contains `a` itself (a walker inside it).
   */
  function crossesBuilding(a, b) {
    if (onPassage(a, b)) return null;
    var steps = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
    var list = obstacles();
    var lo = [Math.min(a[0], b[0]), Math.min(a[1], b[1])], hi = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    for (var k = 0; k < list.length; k++) {
      var poly = list[k].poly, box = list[k].box;
      if (hi[0] < box[0] || lo[0] > box[2] || hi[1] < box[1] || lo[1] > box[3]) continue;   // nowhere near
      if (insidePolygon(a, poly)) continue;
      for (var i = 1; i < steps; i++) {
        var p = [a[0] + (b[0] - a[0]) * i / steps, a[1] + (b[1] - a[1]) * i / steps];
        if (depthIn(p, poly) > 3) return list[k].id;
      }
    }
    return null;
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
      if (isClosed(edge, stepFree, openAll)) return;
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

  /** True when the point a door leads to (out of `keys`) is only reached by stairs. */
  function upstairsVia(door, keys) {
    var point = pointVia(door, keys);
    return !!(point && point.upstairs);
  }

  /** The doors that reach a target, from the routes data. */
  function doorsFor(routes, target, stepFree) {
    // Doors students are not meant to use never end a route.
    var ids = Object.keys(routes.nodes).filter(function (id) { return !routes.nodes[id].staffOnly; });
    var direct = ids.filter(function (id) {
      var n = routes.nodes[id];
      var serves = n.serves || [];
      if (target.svcKeys) return target.svcKeys.some(function (key) { return serves.indexOf(key) >= 0; });
      return target.svc ? serves.indexOf(target.svc) >= 0
        : n.place === target.place || serves.indexOf(target.place) >= 0;
    });
    if (target.place && !target.svc) {
      // A door kept for particular rooms ("Finance Unit") is used for those
      // rooms only, unless the building has no other way in.
      var forRoom = direct.filter(function (id) { return (routes.nodes[id].rooms || []).indexOf(target.listing) >= 0; });
      var general = direct.filter(function (id) { return !routes.nodes[id].rooms; });
      direct = forRoom.length ? forRoom : general.length ? general : direct;
    }
    var found = direct.length || target.svcKeys || !target.svc ? direct
      // A service point with no door of its own is reached through its building.
      : ids.filter(function (id) { return routes.nodes[id].place === target.parent; });
    if (!stepFree) return found;
    if (target.svcKeys) {
      // "Nearest" in step-free mode: leave out points only reached by stairs.
      found = found.filter(function (id) { return !upstairsVia(routes.nodes[id], target.svcKeys); });
    }
    var open = found.filter(function (id) { return routes.nodes[id].step !== 'stairs'; });
    var ramps = open.filter(function (id) { return routes.nodes[id].step === 'ramp'; });
    return ramps.length ? ramps : open;       // a confirmed ramp wins when there is one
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
      return {
        name: places[id].name, open: !!places[id].open,
        poly: places[id].shape.trim().split(/\s+/).map(function (pair) { return pair.split(',').map(Number); })
      };
    });
    return polygons;
  }

  function polygonDistance(point, poly) {
    var inside = false, best = Infinity;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > point[1]) !== (yj > point[1]) && point[0] < (xj - xi) * (point[1] - yi) / (yj - yi) + xi) inside = !inside;
      best = Math.min(best, Math.hypot(point[0] - project(point, poly[j], poly[i]).xy[0], point[1] - project(point, poly[j], poly[i]).xy[1]));
    }
    return inside ? 0 : best;
  }

  // ---- step-by-step wording ---------------------------------------------------

  function roundTo5(m) { return Math.max(5, Math.round(m / 5) * 5); }

  /**
   * Plain-words steps for a path of node ids. A step ends where the walker has
   * to turn (35 degrees or more) or at the destination. Left and right come
   * from the path's own geometry, so they hold however the plan is rotated.
   * @param {Array} path the same points' plan positions (the first may be the
   *   walker's own snapped position, which is not a network point)
   * @param {string} destination the name to walk to, from the campus data
   */
  function stepsFor(routes, ids, path, destination) {
    var out = [], run = 0, passing = '', runDir = null, through = null;
    function passageBetween(x, y) {
      for (var k = 0; k < routes.edges.length; k++) {
        var e = routes.edges[k];
        if (e[2] && e[2].passage && ((e[0] === x && e[1] === y) || (e[0] === y && e[1] === x))) return e[2];
      }
      return null;
    }
    out.turns = [];             // { xy, text } where each turn is, for spoken guidance
    function angleBetween(v1, v2) {
      // Plan y grows downward, so a positive angle is a turn to the right.
      return Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1]) * 180 / Math.PI;
    }
    for (var i = 1; i < ids.length; i++) {
      var a = path[i - 1], b = path[i];
      run += metres(a, b);
      through = through || passageBetween(ids[i - 1], ids[i]);
      var last = i === ids.length - 1;
      var turn = '', verb = 'turn';
      if (!runDir) runDir = [b[0] - a[0], b[1] - a[1]];
      if (!last) {
        var c = path[i + 1];
        var v1 = [b[0] - a[0], b[1] - a[1]], v2 = [c[0] - b[0], c[1] - b[1]];
        var angle = angleBetween(v1, v2);
        var drift = angleBetween(runDir, v2);
        if (Math.abs(angle) >= 35) turn = angle > 0 ? 'right' : 'left';
        // Several gentle bends that add up to a real change of direction.
        else if (Math.abs(drift) >= 40) { turn = drift > 0 ? 'right' : 'left'; verb = 'bear'; }
        // A turn a few steps from the start isn't worth a step of its own.
        if (turn && !out.length && run < 8) { turn = ''; runDir = v2; }
        if (!turn) {
          // Walking straight past a building's door: worth naming once ("past the Canteen").
          var node = routes.nodes[ids[i]] || {};
          var name = node.kind === 'door' && node.place && GSL.campus.places[node.place] ? GSL.campus.places[node.place].name : '';
          var endPlace = (routes.nodes[ids[ids.length - 1]] || {}).place;
          if (name && !passing && name !== destination && node.place !== endPlace) passing = name;
          continue;
        }
      }
      var towards = last ? destination : headingFor(routes, ids, i, destination);
      var past = through ? ' through the walkway' + (through.stairs ? ', using its stairs' : '')
        : passing && passing !== towards ? ' past ' + the(passing) : '';
      if (last) { out.push('Walk ' + roundTo5(run) + ' m' + past + ' to ' + the(destination) + '.'); break; }
      // Turning into a walkway through a building: name the walkway, not the building.
      var into = passageBetween(ids[i], ids[i + 1]);
      var where = into && into.say ? 'into ' + into.say : 'towards ' + the(towards);
      out.push('Walk ' + roundTo5(run) + ' m' + past + ', then ' + verb + ' ' + turn + ' ' + where + '.');
      out.turns.push({ xy: b, text: (verb === 'bear' ? 'Bear ' : 'Turn ') + turn + ' ' + where + '.' });
      run = 0; passing = ''; runDir = null; through = null;
    }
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
      '<circle class="goal-ring" r="14"/><circle class="goal" r="5"/>';
    o.layer.appendChild(svg);
    var casing = svg.querySelector('.casing');
    var line = svg.querySelector('.path');
    var lead = svg.querySelector('.lead');
    var goal = svg.querySelector('.goal');
    var goalRing = svg.querySelector('.goal-ring');

    var active = null;      // { target, label, room }
    var current = null;     // last computed route
    var lastRun = 0;
    var pending = null;     // timer for a fix that arrived inside the throttle gap
    var stepFree = false;   // prefer ramps, skip stairs
    var startPick = 'gate'; // where to start from when there is no live position
    var stepsOpen = false;  // keep the step list open across refreshes

    function pts(list) { return list.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }

    function esc(text) { return GSL.map.esc(text); }

    function say(html, mode) {
      o.bar.hidden = !html;
      o.bar.className = 'route-bar' + (mode ? ' ' + mode : '');
      o.bar.innerHTML = html ? html + '<button type="button" class="route-clear" aria-label="Clear directions">' + GSL.icons.CLOSE + '</button>' : '';
    }

    function hideLine() { svg.style.display = 'none'; current = null; }

    /**
     * The places a walker can say they are starting from: every building with
     * a point on the network, listed by its name from the campus data, each
     * mapped to its first point.
     */
    var startChoices = [];
    Object.keys(routes.nodes).forEach(function (id) {
      var place = routes.nodes[id].place;
      if (!place || !places[place] || routes.nodes[id].staffOnly) return;
      if (startChoices.some(function (c) { return c.place === place; })) return;
      startChoices.push({ place: place, node: id, name: places[place].name });
    });
    startChoices.sort(function (a, b) { return a.name.localeCompare(b.name); });

    function startPicker() {
      var pickedPlace = routes.nodes[startPick].place;
      return '<label class="r-opt">From <select class="r-from-pick" aria-label="Where you are starting from">' +
        startChoices.map(function (c) {
          return '<option value="' + esc(c.node) + '"' + (c.place === pickedPlace ? ' selected' : '') + '>' + esc(c.name) + '</option>';
        }).join('') + '</select></label>';
    }

    function stepFreeBox() {
      return '<label class="r-opt"><input type="checkbox" class="r-stepfree"' + (stepFree ? ' checked' : '') + '> Step-free</label>';
    }

    /** The live dot if there is one, otherwise the door the walker picked. */
    function startPoint() {
      var here = o.locator && o.locator.position();
      if (here) return { xy: [here.x, here.y], live: true };
      return { xy: routes.nodes[startPick].xy, live: false, id: startPick };
    }

    /**
     * Find the shortest route to the active target.
     * @param {boolean} openAll  pretend closed links are open (to tell the walker
     *   what a closure is costing them)
     * @returns {object|null} { best, start, snapped } or null when there is no route
     */
    function solve(openAll) {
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
          // On campus but too far from any path: fall back to the picked door.
          start = { xy: routes.nodes[startPick].xy, live: false, id: startPick, farAway: true };
          startId = startPick;
        }
      }

      // Starting from a building picked by name: we don't know which door the
      // walker is at, so leave by whichever of its entrances gives the shortest walk.
      var starts = [startId];
      if (startId !== '@start') {
        var startPlace = routes.nodes[startId].place;
        if (startPlace) {
          starts = Object.keys(routes.nodes).filter(function (n) {
            var node = routes.nodes[n];
            return node.place === startPlace && (n === startId || (node.kind === 'door' && !node.staffOnly && !(stepFree && node.step === 'stairs')));
          });
        }
      }

      var finder = ngraphPath.aStar(graph, { distance: function (a, b, link) { return link.data.m; } });
      var best = null;
      starts.forEach(function (from) {
        doorsFor(routes, active.target, stepFree).forEach(function (doorId) {
          var found = finder.find(from, doorId);
          if (!found.length) return;
          found.reverse();                                     // ngraph returns goal-first
          var path = found.map(function (n) { return n.data.xy; });
          var m = lineLength(path) + (snapped ? snapped.offMetres : 0);
          var cost = m + stairsCost(routes.nodes[doorId], start);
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
    function stairsCost(door, start) {
      if (!active.target.svcKeys) return 0;
      var point = pointVia(door, active.target.svcKeys);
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
          return node.place === id && node.kind === 'door' && !node.staffOnly && !(stepFree && node.step === 'stairs');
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

    /** Work out and show the route; returns a short summary for callers. */
    function compute(rerouted) {
      if (!active) return null;
      lastRun = Date.now();

      if (!doorsFor(routes, active.target, stepFree).length) {
        return fail('Directions to ' + esc(active.label) + ' aren&rsquo;t mapped yet.');
      }
      var result = solve(false);
      if (!result) return fail('No ' + (stepFree ? 'step-free ' : 'open ') + 'path to ' + esc(active.label) + ' right now.');
      var destination = destinationName(result.best.door);

      var best = result.best, start = result.start, snapped = result.snapped;
      var door = routes.nodes[best.door];
      var total = best.m;

      // If a closed link is costing the walker a detour, say so and why.
      var detour = '';
      var anyClosed = routes.edges.some(function (edge) { return edge[2] && edge[2].blocked; });
      if (anyClosed) {
        var open = solve(true);
        if (open && open.best.m < total - 5) {
          var why = closuresOn(open.best.ids);
          detour = '<span class="r-draft">Avoiding ' + esc(why.length ? why.join(', ') : 'a closed path') +
            ' (+' + Math.round(total - open.best.m) + ' m).</span>';
        }
      }

      current = { path: best.path, door: best.door, lead: snapped ? [start.xy, snapped.xy] : null };
      casing.setAttribute('points', pts(best.path));
      line.setAttribute('points', pts(best.path));
      // A short dashed lead from the dot to the path it was snapped onto.
      lead.setAttribute('points', snapped ? pts([start.xy, snapped.xy]) : '');
      var end = best.path[best.path.length - 1];
      goal.setAttribute('cx', end[0]); goal.setAttribute('cy', end[1]);
      goalRing.setAttribute('cx', end[0]); goalRing.setAttribute('cy', end[1]);
      svg.style.display = '';

      // Arrived: close enough with a live fix, or already standing at the picked place.
      var arrived = total <= ARRIVED_M && (start.live || total < 3);
      var mins = Math.max(1, Math.round(total / WALK_M_PER_MIN));
      var inside = active.room ? '<span class="r-in">' + esc(cap(GSL.search.placeDetail(active.room))) + '</span>' : '';
      var via = (door.serves || []).filter(function (key) { return places[key]; })[0];
      var targetKeys = active.target.svcKeys || (active.target.svc ? [active.target.svc] : []);
      var point = targetKeys.length ? pointVia(door, targetKeys) || servicePoint(targetKeys[0]) : null;
      var access = point && point.upstairs
        ? '<span class="r-door">' + (stepFree ? 'Upstairs, so not step-free: take the stairs inside.' : 'Upstairs: take the stairs inside.') + '</span>'
        : door.step === 'ramp'
        ? '<span class="r-door">Step-free way in' + (via ? ' from ' + esc(the(places[via].name)) : '') + '</span>'
        : stepFree ? '<span class="r-door">Step-free access here is not confirmed yet.</span>' : '';
      var list = arrived ? [] : stepsFor(routes, best.ids, best.path, destination);
      var steps = list.length
        ? '<details class="r-steps"' + (stepsOpen ? ' open' : '') + '><summary>Steps</summary><ol>' +
          list.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol></details>' : '';

      var heading = active.nearest ? active.label + ': ' + destination : active.label;
      var body = arrived
        ? '<b>You&rsquo;re at ' + esc(the(destination)) + '.</b>' + (active.listing ? ' ' + esc(active.listing) + (inside ? ' &middot; ' : '') : ' ') + inside
        : '<b>' + esc(heading) + '</b> <span class="r-meta">' + Math.round(total) + ' m &middot; ' + mins + ' min walk</span>' +
          access + inside + steps;

      say((rerouted ? '<span class="r-flag">Re-routed</span>' : '') + body +
        '<span class="r-opts">' + (start.live ? '' : startPicker()) + stepFreeBox() + voiceBox() + '</span>' + detour +
        (start.farAway ? '<span class="r-draft">You&rsquo;re too far from the paths to start from here, so this starts from the door picked above.</span>' : '') +
        (routes.status === 'draft' ? '<span class="r-draft">' + esc(routes.note) + '</span>' : ''));
      // What to call it in a sentence: the listing when there is one ("the Bookshop in the Southern Student Services").
      var spoken = active.listing ? the(active.listing) + ' in ' + the(destination) : the(destination);
      guide({
        arrived: arrived, rerouted: rerouted, live: start.live, here: start.xy, spoken: spoken,
        metres: Math.round(total), minutes: mins, steps: list, upstairs: !!(point && point.upstairs)
      });
      var fromPlace = !start.live && routes.nodes[start.id] && places[routes.nodes[start.id].place];
      return { ok: true, metres: Math.round(total), minutes: mins, destination: destination, spoken: spoken, arrived: arrived,
        live: start.live, from: fromPlace ? fromPlace.name : '' };
    }

    // ---- spoken guidance (the phone's own text-to-speech, no AI) ---------------

    var TURN_NEAR_M = 12;   // say a turn when the walker is this close to it
    var heard = null;       // what has been said for the current route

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
        if (!heard.arrived) { heard.arrived = true; v.say('You have arrived at ' + g.spoken + '.' + (g.upstairs ? ' It is upstairs. Take the stairs inside.' : ''), { interrupt: true }); }
        return;
      }
      heard.arrived = false;
      if (!heard.started) {
        heard.started = true;
        v.say('Directions to ' + g.spoken + '. ' + g.metres + ' m, about ' + g.minutes + ' min. ' +
          (g.steps[0] || '') + (g.upstairs ? ' It is upstairs. Take the stairs inside.' : ''));
        return;
      }
      if (g.rerouted) {
        heard.turns = {};
        v.say('Re-routed. ' + g.metres + ' m to go. ' + (g.steps[0] || ''), { interrupt: true });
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

    /** The name a route ends at: the service point or building, from the data. */
    function destinationName(doorId) {
      var door = routes.nodes[doorId];
      if (active.target.svcKeys || active.target.svc) {
        var keys = active.target.svcKeys || [active.target.svc];
        var point = pointVia(door, keys) || servicePoint(keys[0]);
        if (point) return point.name;
      }
      return places[active.place || door.place].name;
    }

    function fail(text) {
      hideLine();
      say(text + '<span class="r-opts">' + stepFreeBox() + '</span>', 'warn');
      return { ok: false, text: text.replace(/<[^>]+>/g, '').replace(/&rsquo;/g, '\u2019') };
    }

    /**
     * Ask for directions.
     * @param {{place?:string, room?:string, svc?:string, parent?:string, label?:string, nearestOf?:string}} request
     *   a building (optionally one listing in it), a service point (svc +
     *   the building it is in as `parent`, and its name as `label`), or the
     *   closest of a kind of service (nearestOf: a key of GSL.campus.services)
     */
    function to(request) {
      heard = { started: false, arrived: false, turns: {} };
      if (request.nearestOf) {
        var group = GSL.campus.services[request.nearestOf];
        if (!group) return { ok: false, text: 'That service isn\u2019t on this map.' };
        active = {
          target: { svcKeys: group.points.map(function (point) { return point.key; }) },
          label: request.label || 'Nearest ' + group.name.toLowerCase(), room: '', nearest: true
        };
        return compute(false);
      }
      var place = request.svc ? request.parent : request.place;
      var info = places[place];
      if (!info) return { ok: false, text: 'That place isn\u2019t on this map.' };
      if (info.restricted) {
        active = null; hideLine();
        say('Students don&rsquo;t have access to ' + esc(info.name) + '.', 'warn');
        return { ok: false, text: 'Students don\u2019t have access to ' + info.name + '.' };
      }
      var comma = request.room ? request.room.indexOf(',') : -1;
      var listing = request.room ? (comma > 0 ? request.room.slice(0, comma) : request.room) : '';
      active = {
        target: request.svc ? { svc: request.svc, parent: place } : { place: place, listing: listing },
        label: request.svc ? (request.label || info.name) : (listing ? listing + ' (' + info.name + ')' : info.name),
        room: comma > 0 ? request.room.slice(comma + 1).trim() : '',
        listing: listing,
        place: place
      };
      return compute(false);
    }

    function clear() {
      if (heard && voiceOn()) GSL.voice.quiet();
      heard = null;
      active = null;
      if (pending) { clearTimeout(pending); pending = null; }
      hideLine(); say('');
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
    });
    o.bar.addEventListener('change', function (event) {
      if (event.target.classList.contains('r-stepfree')) { stepFree = event.target.checked; compute(false); }
      else if (event.target.classList.contains('r-from-pick')) { startPick = event.target.value; compute(false); }
      else if (event.target.classList.contains('r-voice')) {
        GSL.voice.pref('guide', event.target.checked);
        if (event.target.checked) { heard = { started: false, arrived: false, turns: {} }; compute(false); }
        else GSL.voice.quiet();
      }
    });
    // <details> toggle events don't bubble, so listen on the way down.
    o.bar.addEventListener('toggle', function (event) {
      if (event.target.classList && event.target.classList.contains('r-steps')) stepsOpen = event.target.open;
    }, true);

    return {
      to: to, clear: clear, update: update,
      /** The route on screen: { path, door, lead } (lead: dot to path), or null. */
      current: function () { return current; },
      /** Where to start without a live position: a network point id. */
      startFrom: function (id) { if (routes.nodes[id]) startPick = id; },
      /** "I'm at the Canteen": start routes there. Returns the place's name, or '' if it has no point. */
      startAtPlace: function (placeId) {
        var choice = startChoices.filter(function (c) { return c.place === placeId; })[0];
        if (!choice) return '';
        startPick = choice.node;
        if (active && !(o.locator && o.locator.position())) compute(false);
        return choice.name;
      },
      /** The destination being shown, or null. */
      showing: function () { return active ? { label: active.label } : null; },
      setStepFree: function (on) { stepFree = !!on; }
    };
  }

  GSL.route = { init: init, crossesBuilding: crossesBuilding };
}(window.GSL));
