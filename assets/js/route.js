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
 * Where a route starts, in order: the live blue dot (snapped to the nearest
 * path), a "you are here" code scanned at a door (?at=), else the main gate.
 *
 * The line only covers outdoor paths up to the door. Inside a building the
 * floor and wing are given in words from the places data.
 */
(function (GSL) {
  'use strict';

  var WALK_M_PER_MIN = 78;          // about 1.3 m/s
  var SNAP_MAX_M = 30;              // further than this from any path: no live start
  var OFF_ROUTE_M = 12;             // further than this from the line: re-route
  var ARRIVED_M = 12;               // closer than this to the door: arrived
  var MIN_GAP_MS = 2000;            // don't recompute more often than this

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
  function buildGraph(routes) {
    var graph = createGraph();
    Object.keys(routes.nodes).forEach(function (id) { graph.addNode(id, routes.nodes[id]); });
    routes.edges.forEach(function (edge) {
      if (edge[2] && edge[2].blocked) return;
      var a = routes.nodes[edge[0]], b = routes.nodes[edge[1]];
      graph.addLink(edge[0], edge[1], { m: metres(a.xy, b.xy) });
    });
    return graph;
  }

  /** Attach a free point to the network by splitting the nearest link. */
  function snap(graph, routes, point, id) {
    var best = null;
    routes.edges.forEach(function (edge) {
      if (edge[2] && edge[2].blocked) return;
      var a = routes.nodes[edge[0]].xy, b = routes.nodes[edge[1]].xy;
      var s = project(point, a, b);
      var d = metres(point, s.xy);
      if (!best || d < best.d) best = { d: d, s: s, edge: edge, a: a, b: b };
    });
    if (!best || best.d > SNAP_MAX_M) return null;

    graph.addNode(id, { xy: best.s.xy, name: 'You' });
    var ends = [[best.edge[0], best.a], [best.edge[1], best.b]];
    // Split the link so the walk can leave the snapped point either way.
    graph.removeLink(graph.getLink(best.edge[0], best.edge[1]));
    ends.forEach(function (end) { graph.addLink(id, end[0], { m: metres(best.s.xy, end[1]) }); });
    return { xy: best.s.xy, offMetres: best.d };
  }

  // ---- destinations ---------------------------------------------------------

  /** The doors that reach a target, from the routes data. */
  function doorsFor(routes, target) {
    var ids = Object.keys(routes.nodes);
    var direct = ids.filter(function (id) {
      var n = routes.nodes[id];
      return (target.svc ? (n.serves || []).indexOf(target.svc) >= 0
        : n.place === target.place || (n.serves || []).indexOf(target.place) >= 0);
    });
    if (direct.length || !target.svc) return direct;
    // A service point with no door of its own is reached through its building.
    var parent = target.parent;
    return ids.filter(function (id) { return routes.nodes[id].place === parent; });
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
    var arrived = false;
    var pending = null;     // timer for a fix that arrived inside the throttle gap

    function pts(list) { return list.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '); }

    function esc(text) { return GSL.map.esc(text); }

    function say(html, mode) {
      o.bar.hidden = !html;
      o.bar.className = 'route-bar' + (mode ? ' ' + mode : '');
      o.bar.innerHTML = html ? html + '<button type="button" class="route-clear" aria-label="Clear directions">' + GSL.icons.CLOSE + '</button>' : '';
    }

    function hideLine() { svg.style.display = 'none'; current = null; }

    /** Where to start from: the live dot, a scanned code, or the gate. */
    function startPoint() {
      var here = o.locator && o.locator.position();
      if (here) return { xy: [here.x, here.y], source: here.manual ? 'code' : 'live', label: here.label };
      return { xy: routes.nodes['gate'].xy, source: 'gate', label: routes.nodes['gate'].name };
    }

    function compute(rerouted) {
      if (!active) return;
      lastRun = Date.now();
      var graph = buildGraph(routes);
      var start = startPoint();
      var startId = '@start';
      var snapped = null;

      if (start.source === 'gate') {
        startId = 'gate';
      } else {
        snapped = snap(graph, routes, start.xy, startId);
        if (!snapped) { startId = 'gate'; start = { xy: routes.nodes['gate'].xy, source: 'gate', label: routes.nodes['gate'].name }; }
      }

      var doors = doorsFor(routes, active.target);
      if (!doors.length) return fail('Directions to ' + esc(active.label) + ' aren&rsquo;t mapped yet.');

      var finder = ngraphPath.aStar(graph, { distance: function (a, b, link) { return link.data.m; } });
      var best = null;
      doors.forEach(function (doorId) {
        var found = finder.find(startId, doorId);
        if (!found.length) return;
        var path = found.map(function (n) { return n.data.xy; }).reverse();  // ngraph returns goal-first
        var m = lineLength(path);
        if (!best || m < best.m) best = { m: m, path: path, door: doorId };
      });
      if (!best) return fail('No open path to ' + esc(active.label) + ' right now.');

      var door = routes.nodes[best.door];
      var offMetres = snapped ? snapped.offMetres : 0;
      var total = best.m + offMetres;

      current = { path: best.path, door: best.door };
      casing.setAttribute('points', pts(best.path));
      line.setAttribute('points', pts(best.path));
      // A short dashed lead from the dot to the path it was snapped onto.
      lead.setAttribute('points', snapped ? pts([start.xy, snapped.xy]) : '');
      var end = best.path[best.path.length - 1];
      goal.setAttribute('cx', end[0]); goal.setAttribute('cy', end[1]);
      goalRing.setAttribute('cx', end[0]); goalRing.setAttribute('cy', end[1]);
      svg.style.display = '';

      arrived = total <= ARRIVED_M;
      var mins = Math.max(1, Math.round(total / WALK_M_PER_MIN));
      var inside = active.room ? '<span class="r-in">' + esc(active.room) + '</span>' : '';
      var where = start.source === 'live' ? '' :
        '<span class="r-from">From ' + (start.source === 'code' ? esc(start.label) : 'the ' + esc(start.label)) + '</span>';
      var body = arrived
        ? '<b>You&rsquo;re at the door.</b> ' + esc(active.label) + (inside ? ' &middot; ' + inside : '')
        : '<b>' + esc(active.label) + '</b> <span class="r-meta">' + Math.round(total) + ' m &middot; ' + mins + ' min walk</span>' +
          '<span class="r-door">Enter by ' + esc(door.name) + (door.step === 'ramp' ? ' (step-free)' : '') + '</span>' + inside + where;
      say((rerouted ? '<span class="r-flag">Re-routed</span>' : '') + body +
        (routes.status === 'draft' ? '<span class="r-draft">' + esc(routes.note) + '</span>' : ''));
    }

    function fail(text) {
      hideLine();
      say(text, 'warn');
    }

    /**
     * Ask for directions.
     * @param {{place?:string, room?:string, svc?:string, parent?:string, label?:string}} request
     *   a building (optionally one listing in it), or a service point (svc +
     *   the building it is in as `parent`, and its name as `label`)
     */
    function to(request) {
      var place = request.svc ? request.parent : request.place;
      var info = places[place];
      if (!info) return;
      if (info.restricted) {
        active = null; hideLine();
        say('Students don&rsquo;t have access to ' + esc(info.name) + '.', 'warn');
        return;
      }
      var comma = request.room ? request.room.indexOf(',') : -1;
      var listing = request.room ? (comma > 0 ? request.room.slice(0, comma) : request.room) : '';
      active = {
        target: request.svc ? { svc: request.svc, parent: place } : { place: place },
        label: request.svc ? (request.label || info.name) : (listing ? listing + ' (' + info.name + ')' : info.name),
        room: comma > 0 ? request.room.slice(comma + 1).trim() : ''
      };
      compute(false);
    }

    function clear() {
      active = null; arrived = false;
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
      var left = !!(here && !here.manual && current && distanceToLine([here.x, here.y], current.path) > OFF_ROUTE_M);
      compute(left);
    }

    o.bar.addEventListener('click', function (event) {
      if (event.target.closest('.route-clear')) clear();
    });

    return { to: to, clear: clear, update: update, _graph: function () { return buildGraph(routes); } };
  }

  GSL.route = { init: init, _metres: metres, _project: project };
}(window.GSL));
