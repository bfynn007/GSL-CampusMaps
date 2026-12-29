/**
 * knust/routes.js — the walkable network for the KNUST map.
 *
 * STATUS: DRAFT. Traced along the roads and walkways visible on the illustrated
 * plan (assets/img/knust/knust-precinct-plan.webp), not walked on site. Doors sit at
 * the buildings' GPS readings (2026-12-17). Same format as makola/routes.js (see its header); coordinates
 * are pixels of the plan image. Whether a way in has stairs is not known here,
 * so No stairs says so instead of drawing a line.
 */
window.GSL = window.GSL || {};
window.GSL.campus = window.GSL.campus || {};

window.GSL.campus.routes = {
  status: 'draft',
  note: 'Routes are traced from the campus plan and have not been walked yet. Follow the signs on the ground.',
  start: 'icil',
  askAt: 'Please ask a member of staff.',

  nodes: {
    'icil':     { xy: [650, 140], kind: 'door', place: 'gsl-kumasi' },
    'agric':    { xy: [567, 370], kind: 'door', place: 'new-college-block' },
    'cabe':     { xy: [618, 764], kind: 'door', place: 'new-cabe-building' },
    'ay-gate':  { xy: [694, 658], kind: 'door', place: 'ayeduase-gate' },
    'lib':      { xy: [372, 428], kind: 'door', place: 'library-mall' },
    'eng-gate': { xy: [697, 922], kind: 'door', place: 'engineering-gate' },

    'top-icil': { xy: [645, 90], kind: 'junction' },
    'top-w':    { xy: [415, 32], kind: 'junction' },
    'w-230':    { xy: [322, 228], kind: 'junction' },
    'loop-1':   { xy: [400, 266], kind: 'junction' },
    'loop-2':   { xy: [468, 300], kind: 'junction' },
    'agric-rd': { xy: [548, 352], kind: 'junction' },
    'w-400':    { xy: [255, 404], kind: 'junction' },
    'w-600':    { xy: [236, 600], kind: 'junction' },
    'w-795':    { xy: [226, 795], kind: 'junction' },
    's-380':    { xy: [380, 790], kind: 'junction' },
    's-600':    { xy: [600, 779], kind: 'junction' },

    // The middle of campus, traced from OpenStreetMap (2026-12-17): the service
    // road round the New Agric building, south to Ayeduase Road by the gate,
    // then the path down to the east end of Duncanson Road.
    'm-1':      { xy: [618, 373], kind: 'junction' },
    'm-2':      { xy: [608, 430], kind: 'junction' },
    'm-3':      { xy: [598, 474], kind: 'junction' },
    'm-4':      { xy: [553, 486], kind: 'junction' },
    'm-5':      { xy: [543, 532], kind: 'junction' },
    'm-6':      { xy: [551, 574], kind: 'junction' },
    'm-7':      { xy: [598, 608], kind: 'junction' },
    'm-8':      { xy: [652, 613], kind: 'junction' },
    'm-9':      { xy: [680, 632], kind: 'junction' },
    'gate':     { xy: [675, 651], kind: 'junction' },
    'p-1':      { xy: [664, 658], kind: 'junction' },
    'p-2':      { xy: [650, 671], kind: 'junction' },
    'p-3':      { xy: [603, 686], kind: 'junction' },
    'p-4':      { xy: [602, 713], kind: 'junction' },
    'p-5':      { xy: [599, 738], kind: 'junction' },
    'd-east':   { xy: [620, 745], kind: 'junction' },

    // Ayeduase Road from Poku Transport Road to the gate, and the road south
    // from the gate to the Engineering Gate (drawn on the plan at x 697).
    'ay-lib':   { xy: [378, 474], kind: 'junction' },
    'ay-mid':   { xy: [464, 520], kind: 'junction' },
    'ay-610':   { xy: [610, 629], kind: 'junction' },
    'e-750':    { xy: [697, 750], kind: 'junction' },
    'e-868':    { xy: [697, 868], kind: 'junction' }
  },

  edges: [
    ['icil', 'top-icil'], ['top-icil', 'top-w'], ['top-w', 'w-230'],
    ['w-230', 'loop-1'], ['loop-1', 'loop-2'], ['loop-2', 'agric-rd'], ['agric-rd', 'agric', { needsSiteCheck: true, site: 'which side of the building the entrance is on is not surveyed' }],
    ['w-230', 'w-400'], ['w-400', 'w-600'], ['w-600', 'w-795'], ['w-795', 's-380'], ['s-380', 's-600'],
    ['agric-rd', 'm-1'], ['m-1', 'm-2'], ['m-2', 'm-3'], ['m-3', 'm-4'], ['m-4', 'm-5'],
    ['m-5', 'm-6'], ['m-6', 'm-7'], ['m-7', 'm-8'], ['m-8', 'm-9'], ['m-9', 'gate'],
    ['gate', 'p-1'], ['p-1', 'p-2'], ['p-2', 'p-3'], ['p-3', 'p-4'], ['p-4', 'p-5'],
    ['p-5', 'd-east'], ['p-5', 's-600'],
    ['d-east', 'cabe', { needsSiteCheck: true, site: 'which side of the building the entrance is on is not surveyed' }],
    ['w-400', 'ay-lib'], ['ay-lib', 'ay-mid'], ['ay-mid', 'ay-610'], ['ay-610', 'gate'],
    ['ay-lib', 'lib', { needsSiteCheck: true, site: 'which side of the Library Mall the entrance is on is not surveyed' }],
    ['gate', 'ay-gate'], ['ay-gate', 'e-750'], ['e-750', 'e-868'], ['e-868', 'eng-gate'],
    ['s-600', 'cabe', { needsSiteCheck: true, site: 'which side of the building the entrance is on is not surveyed' }]
  ]
};
