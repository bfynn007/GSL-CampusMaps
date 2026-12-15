/**
 * gimpa/routes.js — the walkable network for the GIMPA map.
 *
 * STATUS: DRAFT. Traced along the roads and walkways visible on the illustrated
 * plan (assets/img/gimpa/gimpa-precinct-plan.webp), not walked on site. Doors sit at
 * the place pins. Same format as makola/routes.js (see its header); coordinates
 * are pixels of the plan image. Whether a way in has stairs is not known here,
 * so No stairs says so instead of drawing a line.
 */
window.GSL = window.GSL || {};
window.GSL.campus = window.GSL.campus || {};

window.GSL.campus.routes = {
  status: 'draft',
  note: 'Routes are traced from the campus plan and have not been walked yet. Follow the signs on the ground.',
  start: 'parking',
  askAt: 'Please ask at the Admin Office.',

  nodes: {
    'parking':    { xy: [246, 196], kind: 'door', place: 'parking' },
    'admin':      { xy: [300, 214], kind: 'door', place: 'admin-office' },
    'canteen-1':  { xy: [290, 316], kind: 'door', place: 'canteen-1' },
    // Lecture Halls 1 and 2 and the Library are in the one central teaching
    // block, entered from the glass front on the south side.
    'lh2':        { xy: [330, 440], kind: 'door', place: 'lecture-hall-2' },
    'lh1':        { xy: [342, 440], kind: 'door', place: 'main-building' },
    'library':    { xy: [354, 440], kind: 'door', place: 'library' },
    'canteen-2':  { xy: [252, 548], kind: 'door', place: 'canteen' },
    'parking-2':  { xy: [372, 522], kind: 'door', place: 'parking-2' },

    'drive-top':  { xy: [325, 68], kind: 'junction' },
    'drive':      { xy: [325, 190], kind: 'junction' },
    'drive-low':  { xy: [325, 300], kind: 'junction' },
    'ne':         { xy: [690, 75], kind: 'junction' },
    'e-300':      { xy: [690, 300], kind: 'junction' },
    'e-420':      { xy: [682, 422], kind: 'junction' },
    'se':         { xy: [590, 466], kind: 'junction' },
    's-440':      { xy: [440, 490], kind: 'junction' },
    'front':      { xy: [345, 490], kind: 'junction' },
    'sw':         { xy: [315, 495], kind: 'junction' },
    'w-545':      { xy: [315, 546], kind: 'junction' }
  },

  edges: [
    ['parking', 'drive'], ['admin', 'drive'], ['drive-top', 'drive'], ['drive', 'drive-low'],
    ['drive-low', 'canteen-1', { needsSiteCheck: true, site: 'the way in to the canteen from the drive is not surveyed' }],
    ['drive-top', 'ne'], ['ne', 'e-300'], ['e-300', 'e-420'], ['e-420', 'se'], ['se', 's-440'], ['s-440', 'front'],
    ['front', 'sw'], ['sw', 'w-545'], ['w-545', 'canteen-2'], ['s-440', 'parking-2'], ['front', 'parking-2'],
    ['front', 'lh2'], ['front', 'lh1'], ['front', 'library']
  ]
};
