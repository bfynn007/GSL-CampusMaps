/**
 * knust.js — content for the KNUST (Kumasi) campus map.
 * Same shape as gimpa.js; see that file for what each field means.
 */
window.GSL = window.GSL || {};

window.GSL.campus = {

  name: 'KNUST',

  // The plan image's size in pixels. The plan is north-up and lines up with
  // OpenStreetMap at 0.8 m per pixel, anchored on the Ayeduase Gate (2026-12-17).
  // All three GPS readings below land on their buildings at that scale.
  plan: { width: 1254, height: 1254, metresPerPixel: 0.8 },

  places: {
    'gsl-kumasi': {
      name: 'ICIL Building',
      sub: 'International Center for Innovative Learning. The main law school building.',
      road: 'Mango Road',
      x: 51.8, y: 11.6, r: '13%',
      shot: 'assets/img/knust/gsl-kumasi-campus.webp',
      where: 'A standalone building with a pitched roof, set back from Mango Road among the trees, north of the dense hostel blocks.',
      classes: [
        { day: 'Wednesday and Thursday', what: 'Pre-Bar class' },
        { what: 'Part Two classes' }
      ],
      rooms: [
        'Lecture Hall, ground floor',
        'Two Lecture Halls, first floor',
        'Library, first floor',
        'Student Washroom, ground floor',
        'Two Student Washrooms, first floor',
        'Staff Washroom, ground floor'
      ],
      gps: '6.6791449,-1.5641091'
    },

    'new-college-block': {
      name: 'New Agriculture and Natural Resource Building',
      sub: 'College of Agriculture and Natural Resources, KNUST',
      road: 'Near the KNUST Library Mall',
      x: 45.3, y: 31.5, r: '8%',
      shot: 'assets/img/knust/new-college-block.webp',
      where: 'The green-roofed building on the bend of the road, just east of the long green-roofed blocks and a short walk east of the KNUST Library Mall.',
      classes: [
        { day: 'Friday and Saturday', what: 'Pre-Bar weekend class', room: 'Ground floor and first floor' }
      ],
      gps: '6.6774736,-1.5647474'
    },

    'new-cabe-building': {
      name: 'New CABE Building',
      sub: 'College of Art and Built Environment',
      road: 'Duncanson Road',
      x: 49.6, y: 61.4, r: '8%',
      shot: 'assets/img/knust/new-cabe-building.webp',
      where: 'The curved building beside Duncanson Road, by the CCB bus stop, a short walk south-west of the Ayeduase Gate.',
      classes: [
        { day: 'Monday and Tuesday', what: 'Pre-Bar regular class', room: 'LH3 GF, LH3 FF and LH3 SF' }
      ],
      gps: '6.6748828,-1.5644005'
    },

    // Landmarks people start from or ask for. They have no classes; they are
    // pins so that routes can start and end at them. Positions and names are
    // from OpenStreetMap (2026-12-17).
    'ayeduase-gate': {
      name: 'Ayeduase Gate',
      sub: 'Campus gate, on Ayeduase Road',
      road: 'Ayeduase Road',
      x: 55.3, y: 52.4, r: '6%',
      where: 'The gate where Ayeduase Road leaves the campus towards Ayeduase town, at the junction with the road down to the Engineering Gate.',
      gps: '6.675654,-1.563869'
    },

    'library-mall': {
      name: 'KNUST Library Mall',
      sub: 'Main university library',
      road: 'Ayeduase Road',
      x: 28.7, y: 27.1, r: '11%',
      where: 'The large plus-shaped, green-roofed building on the north side of Ayeduase Road, at its junction with Poku Transport Road.',
      gps: '6.677325,-1.566195'
    },

    'engineering-gate': {
      name: 'Engineering Gate',
      sub: 'Campus gate',
      road: 'South of the Ayeduase Gate',
      x: 55.6, y: 73.5, r: '6%',
      where: 'On the road that runs south from the Ayeduase Gate, about 220 m down.',
      gps: '6.673725,-1.563656'
    }
  },

  // Coordinates are in the plan's own 1254 x 1254 space. Every name and position
  // was checked against OpenStreetMap and KNUST's own road list (2026-12-17).
  // Kept few on purpose: the gates and the library are pins (above).
  landmarks: {
    roads: [
      { name: 'Mango Road',          x: 852,  y: 136,  rot: 14 },
      { name: 'Poku Transport Road', x: 304,  y: 265,  rot: -71 },
      { name: 'Ayeduase Road',       x: 470,  y: 522,  rot: 30 },
      { name: 'Duncanson Road',      x: 340,  y: 792,  rot: -2 },
      { name: 'P.V. Obeng Avenue',   x: 230,  y: 585,  rot: -87 },
      { name: 'J K Owusu Avenue',    x: 1020, y: 470,  rot: -86 }
    ],
    places: [
      { name: 'E.O. Asare Auditorium',         x: 619,  y: 530 },
      { name: 'CCB (Owusu Ansah Complex)',     x: 420,  y: 703 },
      { name: 'Architecture Building',         x: 515,  y: 866 },
      { name: 'New Pharmacy Building',         x: 220,  y: 871 },
      { name: 'Kumapley Building',             x: 531,  y: 1074 },
      { name: 'Westend Hostel',                x: 761,  y: 341 }
    ]
  }
};
