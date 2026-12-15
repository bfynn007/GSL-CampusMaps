/**
 * makola/routes.js — the walkable network for the Makola map.
 *
 * STATUS: DRAFT. Drawn from the plan's building footprints and open space, not
 * walked on site. Which door students really use is still to be confirmed.
 * Use tools/routes-admin.html (run the site locally and open /tools/routes-admin.html;
 * it is not part of the deployed site) to move points, add links and mark closures,
 * then paste its export over this file.
 *
 * nodes  id -> { name, xy: [x, y] in plan space, kind, place, serves, step, stepFree, staffOnly }
 *   kind    'gate' | 'door' | 'junction'
 *   place   the building this door belongs to (a key of GSL.campus.places)
 *   serves  extra things reached from this door: service-point keys
 *   stepFree  true  = confirmed: a wheelchair user can get in here without steps
 *             false = confirmed: there are steps at this entrance
 *             null  = not known yet (Step-free never uses it, and says so)
 *   step    'ramp' when the step-free way in is a ramp (only used for wording)
 *   floor   the floor a door arrives on when it isn't the ground floor (the
 *           first-floor walkway into the Administration Block)
 *   reaches 'all' = from this door every floor of the building can be reached
 *           without stairs (the Disability Access Path into the library)
 *   indoor  true = a door reached from inside another building; never a start
 *   staffOnly  true = a door students don't use; routes never end there
 *   noStairsFree  why there is no way in without stairs, said when one is asked for
 *   endAt   what the last step walks to when it isn't the building's door ("the foot of the stairs")
 *   arrive  a last step said after the walk ("Climb the stairs ...")
 *   access  the one-line access note on the directions card for this door
 *   accessOnly true = the accessible way in (the Disability Access Path): used for
 *           routes with no stairs and for what the door serves, not as the
 *           everyday entrance to the rest of the building
 *   rooms   listings (the part before the comma, e.g. 'Finance Unit') this
 *           door is the way in for. Such a door is used only for those
 *           listings; the rest of the building routes to its other doors.
 * start  the door From begins at; askAt  the sentence sending someone to ask in person
 *
 * edges  [from, to] or [from, to, { blocked, stairs, stepFree, note }]
 *   blocked  ignored when routing (closed gate, works in progress); `note` is
 *            shown to walkers when avoiding it costs them a detour
 *   stairs   the link has steps (so it is not step-free)
 *   stepFree true / false / null for this link. When absent, `edgeStepFree`
 *            below applies (and `stairs: true` always means false).
 *   indoor   a link inside buildings (the first-floor walkway); never snapped to
 *   avoid    a link the school says is not for walking; kept in the data (with
 *            `why`) so it stays documented, but routes never use it
 *   needsSiteCheck  drawn from the plan where the plan is too tight to be sure
 *            (`site` says why); routes use it (outdoor paving is level, so it is
 *            still free of stairs), but someone should walk it
 *   passage  a walkway through a building (its line may cross the outline)
 *   say      how the steps name a passage ("turn left into <say>")
 *   along    how a step walking down that passage names it ("walk 15 m along <along>")
 *
 * Link lengths are measured in metres through the geo model, so routes are
 * real distances even though the drawing's scale varies across the plan.
 */
window.GSL = window.GSL || {};
window.GSL.campus = window.GSL.campus || {};

window.GSL.campus.routes = {
  status: 'draft',
  note: 'Routes follow the school’s plan. Paths are still being checked on site.',
  start: 'gate',                                   // From starts at the Main Entrance
  askAt: 'Please ask at the Main Entrance.',        // where to send someone the map can't help
  // Confirmed by the school (2026-11-29): all outdoor paving is level, so an
  // outdoor link is step-free unless it is tagged otherwise (the library
  // walkway's stairs). Set to null if that ever stops being true.
  edgeStepFree: true,

  nodes: {
    // ---- gate and entrance forecourt
    'gate':          { name: 'Main Gate', xy: [575, 226], kind: 'gate', place: 'main-entrance', stepFree: true },
    'seat':          { name: 'Shaded Seating Area', xy: [690, 335], kind: 'door', place: 'shaded-seating-area', stepFree: true },
    'y2':            { name: 'Car park exit', xy: [740, 395], kind: 'junction' },
    'j-cp':          { name: 'Forecourt', xy: [765, 310], kind: 'junction' },
    'carpark':       { name: 'Car Park', xy: [770, 240], kind: 'door', place: 'car-park', stepFree: true },
    'mcp':           { name: 'Main Car Park', xy: [600, 400], kind: 'door', place: 'main-car-park', stepFree: true },
    'exit':          { name: 'Pedestrian exit', xy: [790, 432], kind: 'junction' },

    // ---- library block, its ramp and the rear path
    // The Library & Academic Block is entered from the FRONT (the plaza side) for everything
    // (school, 2026-12-07). The one exception is the way in with no stairs: the Disability
    // Access Path is entered from its BACK, the side of the square ramp block facing the
    // Canteen, off the rear path. It is NOT entered from the library forecourt (ramp-s).
    // accessOnly: ordinary routes don't send people in this way; it is used for routes
    // with no stairs, and for what it serves (the West Wing Washroom, the path itself).
    'lib-ramp':      { name: 'Library ramp entrance', xy: [830, 380], kind: 'door', place: 'library-block', serves: ['wc-west', 'disability-path'], step: 'ramp', stepFree: true, reaches: 'all', accessOnly: true },
    'ramp-s':        { name: 'Library forecourt', xy: [835, 462], kind: 'junction' },
    // Moved 4.5 units north (from y 380) so the rear path clears the top of the ramp structure.
    'rear-w':        { name: 'Rear path', xy: [800, 375.5], kind: 'junction' },
    // Just past the ramp's top-right corner, below the Canteen's bottom-left corner.
    'rear-ramp-e':   { name: 'Rear path, past the top of the ramp', xy: [857, 375.5], kind: 'junction' },
    'canteen-door':  { name: 'Canteen', xy: [880, 380], kind: 'door', place: 'canteen', stepFree: true },
    // Canteen access (school, 2026-11-29): the door facing the Library & Academic Block has
    // only a small raise a wheelchair manages; the west door has small stairs. Clinic door level.
    // West door, facing the Shaded Seating Area and the car park (confirmed by the school).
    'canteen-west':  { name: 'Canteen, west door', xy: [845, 300], kind: 'door', place: 'canteen', stepFree: false },
    'clinic-door':   { name: 'Campus Clinic', xy: [904, 380], kind: 'door', place: 'canteen', serves: ['clinic'], rooms: ['Campus Clinic'], stepFree: true },
    'wcmain-door':   { name: 'Main Washroom', xy: [1012, 380], kind: 'door', place: 'washroom-stores-block', serves: ['wc-main'], stepFree: false },
    // Stores Unit and Procurement Unit (school, 2026-12-07): upper floor at the back of the Main
    // Washroom & Stores Block. The way there is the small path between the Canteen and the block
    // (the narrow strip between the two roofs on the plan), off the rear path, then a stairs up;
    // upstairs the two units face each other. Where along the path the stairs start is not
    // surveyed: the door is drawn about half-way up the strip.
    'stores-path':   { name: 'Path between the Canteen and the Main Washroom & Stores Block', xy: [965, 380], kind: 'junction' },
    'stores-stairs': { name: 'Stairs to the Stores and Procurement Units', xy: [966, 330], kind: 'door', place: 'washroom-stores-block',
                       rooms: ['Procurement Unit', 'Stores Unit'], floor: 'upper', stepFree: false,
                       noStairsFree: 'they are on the upper floor, reached by the stairs off the path beside the Canteen',
                       endAt: 'the foot of the stairs',
                       arrive: 'Climb the stairs to the upper floor. The Stores Unit and the Procurement Unit face each other at the top.',
                       access: 'Upper floor: up the stairs off the path between the Canteen and the Main Washroom & Stores Block.' },
    // Walkway with stairs through the narrow section between the library's second
    // and third hexagonal sections, joining the plaza to the rear path (confirmed
    // by the school). The strip down the block's east side is NOT walkable.
    'gap-n':         { name: 'Library walkway, rear path end', xy: [997, 381], kind: 'junction' },
    'gap-s':         { name: 'Library walkway, plaza end', xy: [997, 475], kind: 'junction' },
    // East Wing Washroom: ground floor, in the third hexagonal section (confirmed by the school).
    'wc-east-door':  { name: 'East Wing Washroom', xy: [1036, 471], kind: 'door', place: 'library-block', serves: ['wc-east'], rooms: ['East Wing Washroom'], stepFree: null },
    // IT Office (DTI): first floor of the third hexagonal section. Its one door opens onto the
    // walkway between the second and third sections. Routes reach it from the FRONT only (the
    // plaza end of the walkway), never from the rear path (school, 2026-12-07). Up the stairs only:
    // there is no lift or ramp (school, 2026-11-30). Where along the walkway the door sits is not
    // surveyed: it is drawn half-way.
    'dti-door':      { name: 'IT Office (DTI)', xy: [997, 428], kind: 'door', place: 'library-block', rooms: ['IT Office (DTI)'], stepFree: false,
                       noStairsFree: 'it is on the first floor, up the stairs, and there is no lift or ramp' },

    // ---- plaza north of the pool
    'plaza-w':       { name: 'Plaza', xy: [880, 474], kind: 'junction' },
    // In front of the second hexagonal section. Once drawn as a door; the school says every route
    // into the block uses the main entrance (below), so it is only a point on the plaza now.
    'plaza-lib':     { name: 'Plaza, in front of the Library & Academic Block', xy: [960, 474], kind: 'junction' },
    // The library's main entrance (school, 2026-12-14): the front (plaza side) of the FIRST of the three
    // hexagonal sections from the left, the one beside the Disability Access Path. It is the way in for
    // the whole block by default (Main Library, Librarian, HOD Offices, Part One, GLC), except what has
    // its own way in: the Reading Room and the IT Office (DTI) by the walkway between the second and
    // third sections, the East Wing Washroom, and the Disability Access Path for No stairs.
    // Drawn at the hexagon's front face on the plan: the block's outline runs about 15 units further out,
    // over the paved band along the front, so the door sits inside its own outline (allowed for a door).
    'lib-main':      { name: 'Library main entrance', xy: [894, 451], kind: 'door', place: 'library-block', stepFree: null,
                       endAt: 'the main entrance of the Library & Academic Block',
                       arrive: {
                         'Main Library': 'Go in here. The Main Library is on the third floor.',
                         "Librarian's Office": "Go in here. The Librarian's Office is on the third floor, the same floor as the Main Library.",
                         'HOD Offices': 'Go in here. The HOD Offices are on the ground floor.',
                         'Part One Classroom': 'Go in here. The Part One Classroom is on the first floor.',
                         'General Legal Council (GLC)': 'Go in here. The General Legal Council (GLC) is on the second floor.'
                       } },
    // Reading Room (school, 2026-12-14): on the third floor, the same floor as the Main Library, but
    // reached by the stairs in the walkway between the second and third hexagonal sections (the
    // walkway the IT Office (DTI) also opens onto), not by the main entrance. Where the stairs start
    // in the walkway is not surveyed: drawn at its plaza end.
    'reading-stairs': { name: 'Stairs to the Reading Room', xy: [997, 461], kind: 'door', place: 'library-block',
                       rooms: ['Reading Room'], floor: 'third', stepFree: false, otherWaysIn: true,
                       endAt: 'the stairs in the walkway between the second and third sections',
                       arrive: 'Climb the stairs to the third floor, the same floor as the Main Library. The Reading Room is there.',
                       access: 'Third floor: up the stairs in the walkway between the second and third sections of the Library & Academic Block.' },
    'plaza-m':       { name: 'Plaza', xy: [1010, 476], kind: 'junction' },
    'plaza-e':       { name: 'Plaza', xy: [1075, 470], kind: 'junction' },
    'pool-w':        { name: 'Beside the pool', xy: [895, 500], kind: 'junction' },

    // ---- administration block, fountain and dome
    'admin-door':    { name: 'Administration Block', xy: [895, 560], kind: 'door', place: 'administration-block', stepFree: true },
    'admin-e':       { name: 'Beside the Administration Block', xy: [897, 700], kind: 'junction' },
    'corr-m':        { name: 'Between the Administration Block and the Dome', xy: [897, 730], kind: 'junction' },
    // Dome access (school, 2026-11-29): the fountain-side door has stairs and a ramp; this side door has stairs only.
    // Side door in the middle of the Dome's long wall facing the Administration Block (confirmed by the school).
    'dome-west':     { name: 'The Dome, side door', xy: [921, 730], kind: 'door', place: 'the-dome', stepFree: false },
    'corr-s':        { name: 'Between the Administration Block and the Dome', xy: [897, 780], kind: 'junction' },
    // Finance Unit door: on the long wing's side facing the Dome (school, 2026-12-14). Used only
    // for the Finance Unit; a walk from the Administration Block as a whole starts at its main door.
    // No stairs into the Finance Unit (school, 2026-12-14).
    'admin-wing':    { name: 'Administration Block, long wing', xy: [872, 780], kind: 'door', place: 'administration-block', rooms: ['Finance Unit'], stepFree: true },
    // The walkway between the two parts of the Administration Block (the many-sided front part and
    // the long rectangular wing), from the side facing the Dome across to the western path by the
    // Management Car Park. Level all the way (school, 2026-12-14). Stairs off it lead up to the
    // first floor: the Hall above the Finance Unit wing on one side, the Part Two Classroom on the other.
    // Where along the walkway the stairs start is not surveyed: drawn half-way, on the walkway
    // itself (the walkway is level: walking past the foot of the stairs doesn't mean climbing them).
    'admin-stairs':  { name: 'Stairs to the Administration Block first floor', xy: [835, 700], kind: 'door', place: 'administration-block',
                       rooms: ['Hall', 'Part Two Classroom'], floor: 'first', stepFree: false, otherWaysIn: true,
                       endAt: 'the stairs',
                       access: 'First floor: up the stairs in the walkway between the two parts of the Administration Block.',
                       arrive: {
                         'Hall': 'Climb the stairs to the first floor and turn towards the Finance Unit side. The Hall is above the Finance Unit.',
                         'Part Two Classroom': 'Climb the stairs to the first floor and turn away from the Finance Unit side, to the Part Two Classroom.'
                       } },
    'admin-se':      { name: 'South end of the corridor', xy: [897, 883], kind: 'junction' },
    // The first-floor walkway from the Library & Academic Block arrives here (school, 2026-11-29):
    // in by the Disability Access Path, then across without stairs to the Administration Block's
    // first floor (Part Two hall, Post Call Classroom, the Hall above the Finance Unit wing).
    'admin-walkway': { name: 'Administration Block, first-floor walkway', xy: [835, 484], kind: 'door', place: 'administration-block', floor: 'first', indoor: true, stepFree: true },

    // ---- the southern edge and the east side of the Dome
    'w4':            { name: 'Western path, south end', xy: [762, 885], kind: 'junction' },
    's-mid':         { name: 'Below the Administration Block', xy: [835, 885], kind: 'junction' },
    'dome-s':        { name: 'Below the Dome', xy: [1000, 883], kind: 'junction' },
    'dome-se':       { name: 'Dome, south-east corner', xy: [1095, 878], kind: 'junction' },
    'dome-e':        { name: 'East of the Dome', xy: [1100, 730], kind: 'junction' },
    'dome-ne':       { name: 'Dome, north-east corner', xy: [1097, 574], kind: 'junction' },
    'pool-s':        { name: 'South of the pool', xy: [935, 572], kind: 'junction' },
    'fountain-view': { name: 'Justice Fountain', xy: [975, 570], kind: 'door', place: 'justice-fountain', stepFree: true },
    'dome-door':     { name: 'The Dome', xy: [1000, 572], kind: 'door', place: 'the-dome', step: 'ramp', stepFree: true },

    // ---- western path: management car park, services, southern block
    'w1':            { name: 'Western path', xy: [762, 486], kind: 'junction' },
    'mgmt':          { name: 'Management Car Park', xy: [713, 500], kind: 'door', place: 'management-car-park', stepFree: true },
    'w2':            { name: 'Western path', xy: [762, 650], kind: 'junction' },
    'w-walk':        { name: 'Western path, by the Administration Block walkway', xy: [762, 700], kind: 'junction' },
    'w3':            { name: 'Western path', xy: [762, 830], kind: 'junction' },
    'sw':            { name: 'Services path', xy: [668, 830], kind: 'junction' },
    'svc-door':      { name: 'Services Block', xy: [660, 780], kind: 'door', place: 'services-block', stepFree: false },
    'sss-door':      { name: 'Southern Student Services', xy: [683, 872], kind: 'door', place: 'southern-student-services', stepFree: true },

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
    // The walkway down the back of the Management Car Park (x ~660, via walk-n) is not for
    // walking: routes use the front path facing the Administration Block (svc-door, sw, w3, w2, w1, exit).
    ['mcp-s', 'planter-n'], ['walk-n', 'planter-n', { avoid: true, why: 'behind the Management Car Park: not for walking (school, 2026-11-29)' }], ['planter-n', 'mgmt'], ['planter-n', 'mcp'], ['planter-n', 'y2'],
    // The ramp is entered from its back, off the rear path (see lib-ramp), not from the forecourt.
    ['y2', 'exit'], ['exit', 'ramp-s'], ['exit', 'rear-w'],
    ['rear-w', 'lib-ramp'], ['lib-ramp', 'rear-ramp-e'],
    ['ramp-s', 'plaza-w'],
    // The old straight link rear-w > canteen-door cut across the top of the ramp structure (59% of its
    // length). The way round squeezes between the Canteen's corner (851,373) and the ramp's (854,378):
    // a gap of about 5 plan units, too tight to be sure from the plan, so it needs walking on site.
    ['rear-w', 'rear-ramp-e', { needsSiteCheck: true, site: 'passes about 2.5 units from both the Canteen corner and the ramp: confirm where people walk' }],
    ['rear-ramp-e', 'canteen-door'], ['canteen-door', 'clinic-door'], ['clinic-door', 'stores-path'], ['stores-path', 'gap-n'], ['gap-n', 'wcmain-door'],
    // The small path between the Canteen and the Main Washroom & Stores Block (school, 2026-12-07).
    ['stores-path', 'stores-stairs', { passage: true, say: 'the small path between the Canteen and the Main Washroom & Stores Block', along: 'the path',
      needsSiteCheck: true, site: 'where along the path the stairs start is not surveyed' }],
    ['gap-s', 'dti-door', { stairs: true, stepFree: false, passage: true, say: 'the walkway between the second and third sections of the Library & Academic Block' }],
    ['dti-door', 'gap-n', { stairs: true, stepFree: false, passage: true, avoid: true, why: 'the back of the Library & Academic Block: routes to the IT Office (DTI) and the rest of the block go in from the front (school, 2026-12-07)' }],
    ['lib-ramp', 'admin-walkway', { indoor: true, passage: true, stepFree: true, say: 'the first-floor walkway to the Administration Block' }],
    ['plaza-w', 'lib-main'], ['plaza-w', 'plaza-lib'], ['plaza-lib', 'gap-s'],
    ['gap-s', 'reading-stairs', { passage: true, say: 'the walkway between the second and third sections of the Library & Academic Block', along: 'the walkway', needsSiteCheck: true, site: 'where in the walkway the stairs to the Reading Room start is not surveyed' }], ['gap-s', 'plaza-m'], ['plaza-m', 'wc-east-door'], ['wc-east-door', 'plaza-e'],
    ['plaza-w', 'pool-w'], ['pool-w', 'admin-door'], ['admin-door', 'pool-s'], ['pool-s', 'fountain-view'],
    ['fountain-view', 'dome-door'], ['admin-door', 'admin-e'], ['admin-e', 'corr-m'], ['corr-m', 'corr-s'], ['corr-m', 'dome-west'], ['admin-wing', 'corr-m'], ['corr-s', 'admin-wing'],
    ['corr-s', 'admin-se', { avoid: true, why: 'the strip between the Finance Unit wing and the Dome, down to the southern edge, is not a path (school, 2026-12-14)' }], ['w3', 'w4'],
    // The level walkway between the two parts of the Administration Block (school, 2026-12-14).
    ['admin-e', 'admin-stairs', { passage: true, say: 'the walkway between the two parts of the Administration Block', along: 'the walkway' }],
    ['admin-stairs', 'w-walk', { passage: true, say: 'the walkway between the two parts of the Administration Block', along: 'the walkway' }],
    ['w4', 's-mid'], ['s-mid', 'admin-se'], ['admin-se', 'dome-s'],
    ['dome-s', 'dome-se'], ['dome-se', 'dome-e'], ['dome-e', 'dome-ne'], ['dome-ne', 'dome-door'],
    ['j-cp', 'canteen-west'], ['canteen-west', 'rear-w'], ['seat', 'j-cp'],
    ['mcp', 'mcp-w'], ['mcp-w', 'mcp-s'],
    ['mcp', 'walk-n', { avoid: true, why: 'behind the Management Car Park: not for walking (school, 2026-11-29)' }], ['mcp-s', 'walk-n', { avoid: true, why: 'behind the Management Car Park: not for walking (school, 2026-11-29)' }], ['walk-n', 'svc-door', { avoid: true, why: 'behind the Management Car Park: not for walking (school, 2026-11-29)' }],
    ['sss-door', 'svc-s'], ['svc-s', 'svc-w'], ['svc-s', 'sss-sw'], ['sss-sw', 'sss-s'], ['sss-s', 'sss-se'], ['sss-se', 'w4'],
    ['exit', 'w1'], ['w1', 'mgmt'], ['w1', 'w2'], ['w2', 'w-walk'], ['w-walk', 'w3'], ['w3', 'sw'], ['sw', 'svc-door'], ['sw', 'sss-door']
  ]
};
