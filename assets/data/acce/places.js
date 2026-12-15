/**
 * acce/places.js — content for the ACCE campus map.
 *
 * Same shape as gimpa/places.js; see that file for what each field means.
 *
 * The Ghana School of Law is hosted on the Accra College of Education campus at
 * East Legon Extension. The GSL administration is in the red-roofed block in
 * the middle of the campus; lectures are in Attraco Hall, the large hall just
 * south of it (school, 2026-12-09).
 *
 * The plan is assets/img/acce/acce-precinct-plan.webp. Laid over OpenStreetMap
 * its buildings and roads match to within a few pixels, at 2.24 px per metre
 * with the admin block's reading (5.65785,-0.16108) at pixel (641, 492):
 *
 *   x = 641 + 2.24 * (metres east),   y = 492 - 2.24 * (metres north)
 *
 * so the pins below sit on the real buildings. Checked against OSM and Google
 * Maps (2026-12-09):
 *   - GSL Administration: the reading is inside the red-roofed block.
 *   - Attraco Hall: the large hall south of the admin block (Google names it;
 *     its gps is the north end of the OSM outline, near Google's pin).
 *   - Library: the reading is inside OSM's "College library building".
 *   - Car Park: the reading is the lot's entrance off the road; the pin is on the lot.
 *   - Canteen: the reading falls on the buildings north of the road round the
 *     open field. NOT yet confirmed which building it is.
 *   - Islamic Mosque: the reading is on the road at the turn-in to the domed
 *     building west of Attraco Hall, so the pin is on that building. Google
 *     labels that building "Atraco TF". NOT yet confirmed on site.
 */
window.GSL = window.GSL || {};

window.GSL.campus = {

  name: 'ACCE',

  // The plan image's size in pixels; 2.24 px per metre, from OpenStreetMap.
  plan: { width: 1254, height: 1254, metresPerPixel: 0.446 },

  places: {
    'attraco-hall': {
      name: 'Attraco Hall',
      sub: 'Lecture hall',
      road: 'Accra College of Education, East Legon',
      x: 47.8, y: 58.2, r: '9%',
      where: 'The large hall with the long grey-green roof, just south of the GSL Administration across the road. Lectures are held here.',
      also: ['lecture hall', 'auditorium', 'lectures', 'classroom', 'atraco hall'],
      classes: [
        { what: 'Pre-Bar classes' }
      ],
      gps: '5.65705,-0.16120'
    },

    'gsl-administration': {
      name: 'GSL Administration',
      sub: 'Admin block, Ghana School of Law offices',
      road: 'Accra College of Education, East Legon',
      x: 49.8, y: 39.0, r: '8%',
      where: 'The red-roofed block in the middle of the campus, between the library to the north and Attraco Hall to the south.',
      also: ['admin block', 'administration block', 'admin', 'office', 'offices'],
      gps: '5.65785,-0.16108'
    },

    'library': {
      name: 'Library',
      sub: 'The college library',
      road: 'Accra College of Education, East Legon',
      x: 46.9, y: 27.1, r: '7%',
      where: 'The cross-shaped building with the pale green roof, north of the GSL Administration across the curved road.',
      gps: '5.65857,-0.16132'
    },

    'canteen': {
      name: 'Canteen',
      sub: 'Food and refreshments',
      road: 'Accra College of Education, East Legon',
      x: 67.6, y: 17.4, r: '7%',
      where: 'At the north edge of the campus, among the buildings on the north side of the road that curves round the top of the open field.',
      gps: '5.65900,-0.16022'
    },

    'islamic-mosque': {
      name: 'Islamic Mosque',
      sub: 'Place of prayer',
      road: 'Accra College of Education, East Legon',
      x: 30.9, y: 57.6, r: '6%',
      where: 'West of Attraco Hall: turn off the road onto the short drive, and it is the domed building at the end, among the trees.',
      gps: '5.65669,-0.16163'
    },

    'car-park': {
      name: 'Car Park',
      sub: 'Visitor and staff parking',
      road: 'Accra College of Education, East Legon',
      x: 32.5, y: 37.0, r: '9%',
      where: 'The open lot on the west side of the road, opposite the GSL Administration and south-west of the library.',
      also: ['parking', 'park'],
      gps: '5.65810,-0.16158'
    }
  },

  // Places to eat, shown together when someone asks about food (`about` restates `where`).
  groups: {
    food: {
      members: [
        { place: 'canteen', about: 'At the north edge of the campus, among the buildings on the north side of the road that curves round the top of the open field.' }
      ]
    }
  },

  // Coordinates are in the plan's own 1254 x 1254 space (road names from OpenStreetMap).
  landmarks: {
    roads: [
      { name: 'IPS Road',           x: 300, y: 104, rot: 3 },
      { name: 'Naa Oboshie Street', x: 98,  y: 420, rot: -88 }
    ],
    places: [
      { name: 'Open field', x: 880, y: 470 }
    ]
  }
};
