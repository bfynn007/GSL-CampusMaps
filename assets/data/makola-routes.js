/**
 * makola-routes.js — the walkable network for the Makola map.
 *
 * STATUS: DRAFT. Drawn from the plan's building footprints and open space, not
 * walked on site. Which door students really use is still to be confirmed.
 * Use tools/routes-admin.html (run the site locally and open /tools/routes-admin.html;
 * it is not part of the deployed site) to move points, add links and mark closures,
 * then paste its export over this file.
 *
 * nodes  id -> { name, xy: [x, y] in plan space, kind, place, serves, step, staffOnly }
 *   kind    'gate' | 'door' | 'junction'
 *   place   the building this door belongs to (a key of GSL.campus.places)
 *   serves  extra things reached from this door: service-point keys
 *   step    'ramp' | 'stairs' | undefined (not yet known); drives the Step-free option
 *   staffOnly  true = a door students don't use; routes never end there
 *   rooms   listings (the part before the comma, e.g. 'Finance Unit') this
 *           door is the way in for. Such a door is used only for those
 *           listings; the rest of the building routes to its other doors.
 * edges  [from, to] or [from, to, { blocked, stairs, note }]
 *   blocked  ignored when routing (closed gate, works in progress); `note` is
 *            shown to walkers when avoiding it costs them a detour
 *   stairs   skipped by the Step-free option
 *   passage  a walkway through a building (its line may cross the outline)
 *   say      how the steps name a passage ("turn left into <say>")
 *
 * Link lengths are measured in metres through the geo model, so routes are
 * real distances even though the drawing's scale varies across the plan.
 */
window.GSL = window.GSL || {};
window.GSL.campus = window.GSL.campus || {};

window.GSL.campus.routes = {
  status: 'draft',
  note: 'Routes follow the school’s plan. Paths are still being checked on site.',

  nodes: {
    // ---- gate and entrance forecourt
    'gate':          { name: 'Main Gate', xy: [575, 226], kind: 'gate', place: 'main-entrance' },
    'seat':          { name: 'Shaded Seating Area', xy: [690, 335], kind: 'door', place: 'shaded-seating-area' },
    'y2':            { name: 'Car park exit', xy: [740, 395], kind: 'junction' },
    'j-cp':          { name: 'Forecourt', xy: [765, 310], kind: 'junction' },
    'carpark':       { name: 'Car Park', xy: [770, 240], kind: 'door', place: 'car-park' },
    'mcp':           { name: 'Main Car Park', xy: [600, 400], kind: 'door', place: 'main-car-park' },
    'exit':          { name: 'Pedestrian exit', xy: [790, 432], kind: 'junction' },

    // ---- library block, its ramp and the rear path
    'lib-ramp':      { name: 'Library ramp entrance', xy: [835, 432], kind: 'door', place: 'library-block', serves: ['wc-west', 'disability-path'], step: 'ramp' },
    'ramp-s':        { name: 'Library forecourt', xy: [835, 462], kind: 'junction' },
    'rear-w':        { name: 'Rear path', xy: [800, 380], kind: 'junction' },
    'canteen-door':  { name: 'Canteen', xy: [880, 380], kind: 'door', place: 'canteen' },
    // West door, facing the Shaded Seating Area and the car park (confirmed by the school).
    'canteen-west':  { name: 'Canteen, west door', xy: [845, 300], kind: 'door', place: 'canteen' },
    'clinic-door':   { name: 'Campus Clinic', xy: [904, 380], kind: 'door', place: 'canteen', serves: ['clinic'] },
    'wcmain-door':   { name: 'Main Washroom', xy: [1012, 380], kind: 'door', place: 'washroom-stores-block', serves: ['wc-main'] },
    // Walkway with stairs through the narrow section between the library's second
    // and third hexagonal sections, joining the plaza to the rear path (confirmed
    // by the school). The strip down the block's east side is NOT walkable.
    'gap-n':         { name: 'Library walkway, rear path end', xy: [997, 381], kind: 'junction' },
    'gap-s':         { name: 'Library walkway, plaza end', xy: [997, 475], kind: 'junction' },
    // East Wing Washroom: ground floor, in the third hexagonal section (confirmed by the school).
    'wc-east-door':  { name: 'East Wing Washroom', xy: [1036, 471], kind: 'door', place: 'library-block', serves: ['wc-east'] },

    // ---- plaza north of the pool
    'plaza-w':       { name: 'Plaza', xy: [880, 474], kind: 'junction' },
    'lib-south':     { name: 'Library plaza entrance', xy: [960, 474], kind: 'door', place: 'library-block' },
    'plaza-m':       { name: 'Plaza', xy: [1010, 476], kind: 'junction' },
    'plaza-e':       { name: 'Plaza', xy: [1075, 470], kind: 'junction' },
    'pool-w':        { name: 'Beside the pool', xy: [895, 500], kind: 'junction' },

    // ---- administration block, fountain and dome
    'admin-door':    { name: 'Administration Block', xy: [895, 560], kind: 'door', place: 'administration-block' },
    'admin-e':       { name: 'Beside the Administration Block', xy: [897, 700], kind: 'junction' },
    'corr-m':        { name: 'Between the Administration Block and the Dome', xy: [897, 730], kind: 'junction' },
    // Side door in the middle of the Dome's long wall facing the Administration Block (confirmed by the school).
    'dome-west':     { name: 'The Dome, side door', xy: [921, 730], kind: 'door', place: 'the-dome' },
    'corr-s':        { name: 'Between the Administration Block and the Dome', xy: [897, 780], kind: 'junction' },
    'admin-wing':    { name: 'Administration Block, long wing', xy: [872, 780], kind: 'door', place: 'administration-block', rooms: ['Finance Unit'] },
    'admin-se':      { name: 'South end of the corridor', xy: [897, 883], kind: 'junction' },

    // ---- the southern edge and the east side of the Dome
    'w4':            { name: 'Western path, south end', xy: [762, 885], kind: 'junction' },
    's-mid':         { name: 'Below the Administration Block', xy: [835, 885], kind: 'junction' },
    'dome-s':        { name: 'Below the Dome', xy: [1000, 883], kind: 'junction' },
    'dome-se':       { name: 'Dome, south-east corner', xy: [1095, 878], kind: 'junction' },
    'dome-e':        { name: 'East of the Dome', xy: [1100, 730], kind: 'junction' },
    'dome-ne':       { name: 'Dome, north-east corner', xy: [1097, 574], kind: 'junction' },
    'pool-s':        { name: 'South of the pool', xy: [935, 572], kind: 'junction' },
    'fountain-view': { name: 'Justice Fountain', xy: [975, 570], kind: 'door', place: 'justice-fountain' },
    'dome-door':     { name: 'The Dome', xy: [1000, 572], kind: 'door', place: 'the-dome' },

    // ---- western path: management car park, services, southern block
    'w1':            { name: 'Western path', xy: [762, 486], kind: 'junction' },
    'mgmt':          { name: 'Management Car Park', xy: [713, 500], kind: 'door', place: 'management-car-park' },
    'w2':            { name: 'Western path', xy: [762, 650], kind: 'junction' },
    'w3':            { name: 'Western path', xy: [762, 830], kind: 'junction' },
    'sw':            { name: 'Services path', xy: [668, 830], kind: 'junction' },
    'svc-door':      { name: 'Services Block', xy: [660, 780], kind: 'door', place: 'services-block' },
    'sss-door':      { name: 'Southern Student Services', xy: [683, 872], kind: 'door', place: 'southern-student-services' },

    // ---- across the Main Car Park and the striped walkway down to the Services Block
    'mcp-w':         { name: 'Main Car Park, west', xy: [430, 440], kind: 'junction' },
    'mcp-s':         { name: 'Main Car Park, south', xy: [540, 600], kind: 'junction' },
    'walk-n':        { name: 'Walkway to the Services Block', xy: [660, 560], kind: 'junction' },
    'planter-n':     { name: 'Top of the planted strip', xy: [686, 474], kind: 'junction' },

    // ---- round the Services Block and below Southern Student Services
    'svc-s':         { name: 'Between the Services Block and Student Services', xy: [598, 875], kind: 'junction' },
    'svc-w':         { name: 'West of the Services Block', xy: [592, 790], kind: 'junction' },
    'sss-sw':        { name: 'Student Services, south-west', xy: [604, 962], kind: 'junction' },
    'sss-s':         { name: 'Below Student Services', xy: [683, 965], kind: 'junction' },
    'sss-se':        { name: 'Student Services, south-east', xy: [762, 962], kind: 'junction' }
  },

  edges: [
    // Forecourt: open paving, so walkers cut straight across it.
    ['gate', 'seat'], ['gate', 'mcp'], ['mcp', 'seat'], ['mcp', 'y2'], ['seat', 'y2'], ['y2', 'j-cp'], ['j-cp', 'carpark'],
    ['y2', 'rear-w'], ['y2', 'mgmt'], ['mcp', 'mgmt'], ['carpark', 'canteen-west'], ['j-cp', 'rear-w'],
    // Round the top end of the planted strip by the Management Car Park.
    ['mcp-s', 'planter-n'], ['walk-n', 'planter-n'], ['planter-n', 'mgmt'], ['planter-n', 'mcp'], ['planter-n', 'y2'],
    ['y2', 'exit'], ['exit', 'ramp-s'], ['ramp-s', 'lib-ramp'], ['exit', 'rear-w'],
    ['ramp-s', 'plaza-w'],
    ['rear-w', 'canteen-door'], ['canteen-door', 'clinic-door'], ['clinic-door', 'gap-n'], ['gap-n', 'wcmain-door'],
    ['gap-s', 'gap-n', { stairs: true, passage: true, say: 'the walkway between the second and third sections of the Library & Academic Block' }],
    ['plaza-w', 'lib-south'], ['lib-south', 'gap-s'], ['gap-s', 'plaza-m'], ['plaza-m', 'wc-east-door'], ['wc-east-door', 'plaza-e'],
    ['plaza-w', 'pool-w'], ['pool-w', 'admin-door'], ['admin-door', 'pool-s'], ['pool-s', 'fountain-view'],
    ['fountain-view', 'dome-door'], ['admin-door', 'admin-e'], ['admin-e', 'corr-m'], ['corr-m', 'corr-s'], ['corr-m', 'dome-west'], ['admin-wing', 'corr-m'], ['corr-s', 'admin-wing'],
    ['corr-s', 'admin-se'], ['w3', 'w4'], ['w4', 's-mid'], ['s-mid', 'admin-se'], ['admin-se', 'dome-s'],
    ['dome-s', 'dome-se'], ['dome-se', 'dome-e'], ['dome-e', 'dome-ne'], ['dome-ne', 'dome-door'],
    ['j-cp', 'canteen-west'], ['canteen-west', 'rear-w'], ['seat', 'j-cp'],
    ['mcp', 'mcp-w'], ['mcp-w', 'mcp-s'], ['mcp', 'walk-n'], ['mcp-s', 'walk-n'], ['walk-n', 'svc-door'],
    ['sss-door', 'svc-s'], ['svc-s', 'svc-w'], ['svc-s', 'sss-sw'], ['sss-sw', 'sss-s'], ['sss-s', 'sss-se'], ['sss-se', 'w4'],
    ['exit', 'w1'], ['w1', 'mgmt'], ['w1', 'w2'], ['w2', 'w3'], ['w3', 'sw'], ['sw', 'svc-door'], ['sw', 'sss-door']
  ]
};
