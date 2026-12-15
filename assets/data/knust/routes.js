/**
 * knust/routes.js — the walkable network for the KNUST map.
 *
 * STATUS: DRAFT. Traced along the roads and walkways visible on the illustrated
 * plan (assets/img/knust/knust-precinct-plan.webp), not walked on site. Doors sit at
 * the place pins. Same format as makola/routes.js (see its header); coordinates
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
    'agric':    { xy: [432, 372], kind: 'door', place: 'new-college-block' },
    'cabe':     { xy: [532, 1045], kind: 'door', place: 'new-cabe-building' },

    'top-icil': { xy: [645, 90], kind: 'junction' },
    'top-w':    { xy: [415, 32], kind: 'junction' },
    'w-230':    { xy: [322, 228], kind: 'junction' },
    'loop-1':   { xy: [400, 266], kind: 'junction' },
    'loop-2':   { xy: [468, 300], kind: 'junction' },
    'w-400':    { xy: [255, 404], kind: 'junction' },
    'w-600':    { xy: [236, 600], kind: 'junction' },
    'w-795':    { xy: [226, 795], kind: 'junction' },
    's-380':    { xy: [380, 790], kind: 'junction' },
    's-600':    { xy: [600, 779], kind: 'junction' },
    'c-900':    { xy: [618, 900], kind: 'junction' },
    'c-950':    { xy: [630, 948], kind: 'junction' },
    'c-585':    { xy: [585, 948], kind: 'junction' },
    'c-530':    { xy: [528, 968], kind: 'junction' }
  },

  edges: [
    ['icil', 'top-icil'], ['top-icil', 'top-w'], ['top-w', 'w-230'],
    ['w-230', 'loop-1'], ['loop-1', 'loop-2'], ['loop-2', 'agric', { needsSiteCheck: true, site: 'the walkway from the road into the courtyard is not surveyed' }],
    ['w-230', 'w-400'], ['w-400', 'w-600'], ['w-600', 'w-795'], ['w-795', 's-380'], ['s-380', 's-600'],
    ['s-600', 'c-900'], ['c-900', 'c-950'], ['c-950', 'c-585'], ['c-585', 'c-530'],
    ['c-530', 'cabe', { needsSiteCheck: true, site: 'which side of the courtyard the entrance is on is not surveyed' }]
  ]
};
