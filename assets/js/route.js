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

  /** Attach a free point to the network by splitting the nearest link. */
  function snap(graph, routes, point, id, stepFree, openAll) {
    var best = null;
    routes.edges.forEach(function (edge) {
      if (isClosed(edge, stepFree, openAll)) return;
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
    var found = direct.length || target.svcKeys || !target.svc ? direct
      // A service point with no door of its own is reached through its building.
      : ids.filter(function (id) { return routes.nodes[id].place === target.parent; });
    if (!stepFree) return found;
    var open = found.filter(function (id) { return routes.nodes[id].step !== 'stairs'; });
    var ramps = open.filter(function (id) { return routes.nodes[id].step === 'ramp'; });
    return ramps.length ? ramps : open;       // a confirmed ramp wins when there is one
  }

  // ---- step-by-step wording ---------------------------------------------------

  function roundTo5(m) { return Math.max(5, Math.round(m / 5) * 5); }

  /**
   * Plain-words steps for a path of node ids. A step ends where the walker has
   * to turn (35 degrees or more) or at the door. Left and right come from the
   * path's own geometry, so they hold however the plan is rotated.
   */
  function stepsFor(routes, ids) {
    var out = [], run = 0;
    for (var i = 1; i < ids.length; i++) {
      var a = routes.nodes[ids[i - 1]].xy, b = routes.nodes[ids[i]].xy;
      run += metres(a, b);
      var last = i === ids.length - 1;
      var turn = '';
      if (!last) {
        var c = routes.nodes[ids[i + 1]].xy;
        var v1 = [b[0] - a[0], b[1] - a[1]], v2 = [c[0] - b[0], c[1] - b[1]];
        var angle = Math.atan2(v1[0] * v2[1] - v1[1] * v2[0], v1[0] * v2[0] + v1[1] * v2[1]) * 180 / Math.PI;
        // Plan y grows downward, so a positive angle is a turn to the right.
        if (Math.abs(angle) >= 35) turn = angle > 0 ? 'right' : 'left';
        else if (run < 8 || routes.nodes[ids[i]].kind !== 'door') continue;
      }
      var name = routes.nodes[ids[i]].name;
      out.push(last ? 'Walk ' + roundTo5(run) + ' m to ' + name + '.'
        : turn ? 'Walk ' + roundTo5(run) + ' m to ' + name + ', then turn ' + turn + '.'
        : 'Keep going past ' + name + '.');
      if (turn || last) run = 0;
    }
    return out;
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

    /** Every door or gate a walker can say they are standing at. */
    var startChoices = Object.keys(routes.nodes).filter(function (id) {
      return routes.nodes[id].kind !== 'junction';
    }).sort(function (a, b) { return routes.nodes[a].name.localeCompare(routes.nodes[b].name); });

    function startPicker() {
      return '<label class="r-opt">From <select class="r-from-pick" aria-label="Where you are starting from">' +
        startChoices.map(function (id) {
          return '<option value="' + esc(id) + '"' + (id === startPick ? ' selected' : '') + '>' + esc(routes.nodes[id].name) + '</option>';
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

      if (start.live) {
        snapped = snap(graph, routes, start.xy, '@start', stepFree, openAll);
        if (snapped) {
          startId = '@start';
        } else {
          // On campus but too far from any path: fall back to the picked door.
          start = { xy: routes.nodes[startPick].xy, live: false, id: startPick, farAway: true };
          startId = startPick;
        }
      }

      var finder = ngraphPath.aStar(graph, { distance: function (a, b, link) { return link.data.m; } });
      var best = null;
      doorsFor(routes, active.target, stepFree).forEach(function (doorId) {
        var found = finder.find(startId, doorId);
        if (!found.length) return;
        found.reverse();                                     // ngraph returns goal-first
        var path = found.map(function (n) { return n.data.xy; });
        var m = lineLength(path) + (snapped ? snapped.offMetres : 0);
        if (!best || m < best.m) best = { m: m, path: path, ids: found.map(function (n) { return n.id; }), door: doorId };
      });
      return best ? { best: best, start: start, snapped: snapped } : null;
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

    function compute(rerouted) {
      if (!active) return;
      lastRun = Date.now();

      if (!doorsFor(routes, active.target, stepFree).length) {
        return fail('Directions to ' + esc(active.label) + ' aren&rsquo;t mapped yet.');
      }
      var result = solve(false);
      if (!result) return fail('No ' + (stepFree ? 'step-free ' : 'open ') + 'path to ' + esc(active.label) + ' right now.');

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

      current = { path: best.path, door: best.door };
      casing.setAttribute('points', pts(best.path));
      line.setAttribute('points', pts(best.path));
      // A short dashed lead from the dot to the path it was snapped onto.
      lead.setAttribute('points', snapped ? pts([start.xy, snapped.xy]) : '');
      var end = best.path[best.path.length - 1];
      goal.setAttribute('cx', end[0]); goal.setAttribute('cy', end[1]);
      goalRing.setAttribute('cx', end[0]); goalRing.setAttribute('cy', end[1]);
      svg.style.display = '';

      // At the door: close enough with a live fix, or already standing on the picked door.
      var arrived = total <= ARRIVED_M && (start.live || total < 3);
      var mins = Math.max(1, Math.round(total / WALK_M_PER_MIN));
      var inside = active.room ? '<span class="r-in">' + esc(active.room) + '</span>' : '';
      var entry = door.step === 'ramp' ? ' (step-free)' : stepFree ? ' (step access not confirmed)' : '';
      var list = arrived ? [] : stepsFor(routes, best.ids);
      var steps = list.length
        ? '<details class="r-steps"' + (stepsOpen ? ' open' : '') + '><summary>Steps</summary><ol>' +
          list.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol></details>' : '';

      var body = arrived
        ? '<b>You&rsquo;re at the door.</b> ' + esc(active.label) + (inside ? ' &middot; ' + inside : '')
        : '<b>' + esc(active.label) + '</b> <span class="r-meta">' + Math.round(total) + ' m &middot; ' + mins + ' min walk</span>' +
          '<span class="r-door">Enter by ' + esc(door.name) + entry + '</span>' + inside + steps;

      say((rerouted ? '<span class="r-flag">Re-routed</span>' : '') + body +
        '<span class="r-opts">' + (start.live ? '' : startPicker()) + stepFreeBox() + '</span>' + detour +
        (start.farAway ? '<span class="r-draft">You&rsquo;re too far from the paths to start from here, so this starts from the door picked above.</span>' : '') +
        (routes.status === 'draft' ? '<span class="r-draft">' + esc(routes.note) + '</span>' : ''));
    }

    function fail(text) {
      hideLine();
      say(text + '<span class="r-opts">' + stepFreeBox() + '</span>', 'warn');
    }

    /**
     * Ask for directions.
     * @param {{place?:string, room?:string, svc?:string, parent?:string, label?:string, nearestOf?:string}} request
     *   a building (optionally one listing in it), a service point (svc +
     *   the building it is in as `parent`, and its name as `label`), or the
     *   closest of a kind of service (nearestOf: a key of GSL.campus.services)
     */
    function to(request) {
      if (request.nearestOf) {
        var group = GSL.campus.services[request.nearestOf];
        if (!group) return;
        active = {
          target: { svcKeys: group.points.map(function (point) { return point.key; }) },
          label: request.label || 'Nearest ' + group.name.toLowerCase(), room: ''
        };
        compute(false);
        return;
      }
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
    });
    // <details> toggle events don't bubble, so listen on the way down.
    o.bar.addEventListener('toggle', function (event) {
      if (event.target.classList && event.target.classList.contains('r-steps')) stepsOpen = event.target.open;
    }, true);

    return { to: to, clear: clear, update: update };
  }

  GSL.route = { init: init };
}(window.GSL));
