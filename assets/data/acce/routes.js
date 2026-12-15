/**
 * acce/routes.js — the walkable network for the ACCE map.
 *
 * STATUS: DRAFT. Traced along the roads drawn on the plan
 * (assets/img/acce/acce-precinct-plan.webp), which match OpenStreetMap's roads
 * for the campus, but not walked on site. Doors sit at the side of each
 * building facing its road; which door is used, and whether it has stairs, is
 * not known, so No stairs says so instead of drawing a line. Same format as
 * makola/routes.js (see its header); coordinates are pixels of the plan image.
 *
 * Not drawn because not seen on the plan: any path out of the admin compound on
 * its south side, straight across to Attraco Hall. If there is one, the walk
 * from the admin block to the hall is much shorter than the road route here.
 */
window.GSL = window.GSL || {};
window.GSL.campus = window.GSL.campus || {};

window.GSL.campus.routes = {
  status: 'draft',
  note: 'Routes are traced from the campus plan and have not been walked yet. Follow the signs on the ground.',
  start: 'admin',
  askAt: 'Please ask at the GSL Administration.',

  nodes: {
    'admin':    { xy: [632, 434], kind: 'door', place: 'gsl-administration' },
    'hall':     { xy: [602, 656], kind: 'door', place: 'attraco-hall' },
    'library':  { xy: [590, 374], kind: 'door', place: 'library' },
    'canteen':  { xy: [835, 240], kind: 'door', place: 'canteen' },
    'car-park': { xy: [482, 440], kind: 'door', place: 'car-park' },
    'mosque':   { xy: [410, 728], kind: 'door', place: 'islamic-mosque' },

    // The road on the west side of the admin compound, north to south.
    'w-297':    { xy: [512, 297], kind: 'junction' },
    'w-373':    { xy: [514, 373], kind: 'junction' },
    'w-440':    { xy: [512, 440], kind: 'junction' },
    'w-622':    { xy: [514, 622], kind: 'junction' },
    'w-726':    { xy: [510, 726], kind: 'junction' },

    // The curved road between the library and the admin block.
    'c-560':    { xy: [560, 400], kind: 'junction' },
    'c-590':    { xy: [590, 406], kind: 'junction' },
    'c-632':    { xy: [632, 408], kind: 'junction' },
    'c-700':    { xy: [700, 355], kind: 'junction' },
    'c-745':    { xy: [745, 300], kind: 'junction' },

    // The road south of the admin compound, and the road round the field.
    's-602':    { xy: [602, 611], kind: 'junction' },
    'e-582':    { xy: [757, 582], kind: 'junction' },
    'e-297':    { xy: [757, 297], kind: 'junction' },
    'n-800':    { xy: [800, 275], kind: 'junction' },
    'n-835':    { xy: [835, 265], kind: 'junction' }
  },

  edges: [
    // West road
    ['w-297', 'w-373'], ['w-373', 'w-440'], ['w-440', 'w-622'], ['w-622', 'w-726'],
    ['w-440', 'car-park'],
    ['w-726', 'mosque'],

    // Curved road, library and admin block
    ['w-373', 'c-560'], ['c-560', 'c-590'], ['c-590', 'c-632'], ['c-632', 'c-700'], ['c-700', 'c-745'], ['c-745', 'e-297'],
    ['c-590', 'library'],
    ['c-632', 'admin'],

    // North road, between the library and the canteen
    ['w-297', 'e-297'], ['e-297', 'n-800'], ['n-800', 'n-835'], ['n-835', 'canteen'],

    // South road, Attraco Hall, and the east road
    ['w-622', 's-602'], ['s-602', 'e-582'], ['e-582', 'e-297'],
    ['s-602', 'hall']
  ]
};
