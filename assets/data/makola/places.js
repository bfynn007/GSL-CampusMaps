/**
 * makola.js — content for the Makola campus map.
 *
 * places
 *   pin    the plan coordinate the pointer's tip rests on, in the plan's own
 *          1512 x 1036 space
 *   shape  the polygon that lights up when the place is picked, same space
 *   rooms  what is inside the building, listed on the details card and indexed
 *          by the search box
 *   also   extra search terms that should find this place
 *   open   open ground people walk across (parking, seating, the gate, the
 *          ramp). Anything without it is treated as a building that a route
 *          line must not cut through.
 *   structure  open ground that is a raised structure (the ramp): walked
 *          along, by the links that lead onto it, but a route line must
 *          never cut across it.
 *   audience  who may go there: 'public' (the default when absent), 'student'
 *          or 'staff'. Staff-only places are left out of student search and
 *          chat results. Only places the school has marked out of bounds are
 *          'staff'; nothing else is assumed.
 *   hazard true for a hazard (a building site), not a destination: shown as a
 *          warning, with no Directions and never offered as a route target.
 *   hours  opening times. null = not known yet; the assistant says so and
 *          offers a next step instead of guessing.
 *
 * Step-free facts (which doors and floors can be reached without steps) live
 * with the doors in makola/routes.js.
 *
 * services
 *   Emergency services get their own layer: one button each, their own colour,
 *   and a pointer on every place that service can actually be found. A point
 *   with its own `shape` gets a stronger fill than the building holding it.
 *   `upstairs: true` marks a point reached only by stairs: "nearest" prefers
 *   ground-floor points unless the walker is already inside that building,
 *   and Step-free leaves it out.
 *   `indoor: true` marks a ground-floor point inside a teaching block: "nearest"
 *   still prefers the Main Washroom unless the walker is in or right by that block.
 */
window.GSL = window.GSL || {};

window.GSL.campus = {

  name: 'Makola',

  // What the assistant (features/chat.js) suggests and uses in its examples.
  // Other campuses leave this out and get it worked out from their places.
  assistant: {
    knows: 'buildings, offices, washrooms and the clinic',
    intro: ['Where do I pay fees?', 'Washrooms', 'Where is the library?', 'Take me to the Dome'],
    suggest: ['Washrooms', 'Registry', 'Library', 'The Dome', 'Canteen', 'Clinic'],
    at: 'the Canteen', from: 'the Dome', to: 'the canteen', where: 'the Registry',
    helpDesk: { id: 'administration-block', label: 'Help Desk, ground floor', kind: 'room' },
    helpDeskText: 'The <b>Help Desk</b> in the Administration Block may be able to tell you.'
  },

  plan: { width: 1512, height: 1036 },

  places: {
    'main-entrance': {
      name: 'Main Entrance', near: 'Refuse Collection Point', pin: [575, 226],
      open: true,
      shape: '547,194 593,184 616,221 597,244 542,244',
      desc: 'The main campus entrance on the Independence Avenue side. All visitors pass the security checkpoint here.',
      rooms: ['Security Checkpoint at the gate'],
      also: ['Gate', 'Independence Avenue', 'Security', 'Checkpoint']
    },

    // Formerly drawn as "Entrance Construction"; the school says it is where all the
    // campus rubbish goes (2026-12-07). Not a destination for students: no Directions.
    'refuse-collection': {
      name: 'Refuse Collection Point', near: 'Main Entrance', pin: [690, 106],
      shape: '674,44 730,78 720,116 687,131 649,100 650,75',
      desc: 'Where all the campus rubbish is collected, in the upper entrance corner. Not open to students.',
      restricted: true,
      also: ['Rubbish', 'Garbage', 'Waste', 'Refuse', 'Trash', 'Bins', 'Dump', 'Dumpsite', 'Brown roof']
    },

    'shaded-seating-area': {
      name: 'Shaded Seating Area', near: 'Main Entrance', pin: [672, 300],
      open: true,
      shape: '624,220 656,215 742,287 720,322 678,310 612,250',
      desc: 'Trees and shaded seating close to the entrance, between the car park and the Refuse Collection Point.',
      also: ['Trees', 'Benches', 'Rest area']
    },

    'car-park': {
      // Named "Forecourt" so it can't be confused with the Main Car Park.
      name: 'Forecourt Car Park', near: 'Shaded Seating Area', pin: [720, 182],
      open: true,
      shape: '624,155 641,138 748,139 811,193 798,207 748,231 731,248',
      desc: 'Open parking on the entrance forecourt: the row of bays beside the Shaded Seating Area and the second row on the far side of the low wall, with the driveway between them.',
      also: ['Car Park', 'Forecourt', 'Parking area', 'Parking bays', 'Visitor parking']
    },

    'main-car-park': {
      name: 'Main Car Park', near: 'Main Entrance', pin: [549, 444],
      open: true,
      shape: '318,407 445,270 565,246 644,287 775,382 757,462 686,486 686,560 600,696 486,619 375,516',
      desc: 'General and student parking on the west side of campus (left on the map). The pedestrian exit leads toward the centre of campus.',
      also: ['Student parking', 'General parking', 'Visitor parking']
    },

    'canteen': {
      hours: null,     // TODO: opening times not supplied yet
      name: 'Canteen', near: 'Main Washroom & Stores Block', pin: [903, 300],
      shape: '837,178 968,278 958,375 851,373 850,244',
      desc: 'The campus canteen, serving meals and refreshments through the day. The Campus Clinic shares the same roof, at the south end of the block (the bottom on the map).',
      rooms: ['Campus Clinic, south end of the block (bottom on the map)'],
      also: ['Food', 'Dining', 'Lunch', 'Refreshments', 'Eatery', 'Clinic', 'First aid']
    },

    'washroom-stores-block': {
      hours: null,     // TODO: opening times not supplied yet
      name: 'Main Washroom & Stores Block', near: 'Canteen', pin: [1012, 330],
      shape: '974,268 1058,336 1050,374 971,374 972,312',
      // Stores & Procurement (school, 2026-12-07): upper floor, at the BACK of the block (behind the
      // Main Washroom; from above the two share one roof). Reached only by the small path between
      // the Canteen and this block, then a stairs up. Upstairs the Stores Unit and the Procurement
      // Unit face each other. See the 'stores-stairs' door in makola/routes.js.
      desc: 'Student washrooms on the ground floor. Behind them, on the upper floor, are the Stores Unit and the Procurement Unit, facing each other: take the small path between the Canteen and this block, then the stairs up.',
      rooms: ['Main Washroom, ground floor', 'Procurement Unit, upper floor, at the back of the block, opposite the Stores Unit, up the stairs from the path between the Canteen and this block', 'Stores Unit, upper floor, at the back of the block, opposite the Procurement Unit, up the stairs from the path between the Canteen and this block'],
      also: ['Toilet', 'Restroom', 'WC', 'Procurement', 'Stores']
    },

    'library-block': {
      hours: null,     // TODO: opening times not supplied yet
      name: 'Library & Academic Block', near: 'Administration Block', pin: [1020, 440],
      shape: '858,387 1062,386 1064,454 1036,468 1000,457 965,466 930,456 893,466 858,454',
      desc: 'The main teaching and library building. The main entrance is at the front of the first of its three hexagonal sections (left on the map), beside the Disability Access Path. This is a working label; the official building name is still to be confirmed.',
      rooms: [
        'HOD Offices, ground floor',
        'East Wing Washroom, ground floor, in the third (east) hexagonal section',
        'Part One Classroom, first floor',
        'IT Office (DTI), first floor of the third hexagonal section (third from the left on the map), up the stairs from the walkway between the second and third sections',
        'General Legal Council (GLC), second floor',
        'Main Library, third floor',
        "Librarian's Office, third floor, the same floor as the Main Library",
        'Reading Room, third floor, the same floor as the Main Library, up the stairs in the walkway between the second and third hexagonal sections',
        'West Wing Washroom, west end (left on the map) of the upper floors: stairs inside, or no stairs from the Disability Access Path',
        'Walkway to the Administration Block, first floor'
      ],
      also: ['Library', 'Reading room', 'Librarian', 'HOD', 'GLC', 'DTI', 'IT office', 'Part one', 'Classroom']
    },

    'disability-path': {
      name: 'Disability Access Path', near: 'Library & Academic Block', pin: [833, 438],
      open: true, structure: true,
      shape: '806,377 854,378 856,444 808,440',
      desc: 'The way into the Library & Academic Block with no stairs, entered from its back, the side facing the Canteen. The first-floor walkway across to the Administration Block runs above it.',
      also: ['Accessible entrance', 'Wheelchair', 'Ramp', 'Step-free', 'No stairs', 'Walkway']
    },

    'administration-block': {
      hours: null,     // TODO: opening times not supplied yet
      name: 'Administration Block', near: 'Justice Fountain', pin: [835, 590],
      shape: '810,479 863,479 881,514 881,662 866,698 866,867 805,867 805,698 789,662 789,514',
      desc: 'Registry and administrative services, with classrooms on the first floor. A level walkway runs through the block between its many-sided front part and its long rectangular wing, from the side facing the Dome to the path by the Management Car Park.',
      rooms: [
        'Registry, ground floor',
        'Records, ground floor',
        'Help Desk, ground floor',
        "Deputy Registrar's Office, ground floor",
        'Staff Common Room, ground floor',
        'Finance Unit, ground floor, in the long rectangular wing',
        'Part Two Classroom, first floor, up the stairs in the walkway between the two parts of the block',
        'Post Call Classroom, first floor',
        'Hall, first floor, above the Finance Unit wing, up the stairs in the walkway between the two parts of the block (short courses and events are sometimes held here)',
        'Walkway to the Library & Academic Block, first floor'
      ],
      also: ['Registry', 'Records', 'Finance', 'Admin', 'Part two', 'Post call']
    },

    'justice-fountain': {
      name: 'Justice Fountain', near: 'Administration Block', pin: [990, 524],
      shape: '910,490 1047,490 1047,551 910,551',
      desc: "A rectangular pool with a central fountain and a raised scales-of-justice figure. The campus's main landmark.",
      also: ['Pool', 'Scales of justice', 'Water feature', 'Statue']
    },

    'restricted-building': {
      name: 'Restricted Access Building', near: 'Justice Fountain', pin: [1081, 518],
      shape: '1061,479 1093,479 1093,558 1061,558',
      desc: 'The building at the east end of the pool (right on the map). Students do not have access.',
      restricted: true, audience: 'staff',
      also: ['No entry', 'Staff only', 'Restricted']
    },

    'the-dome': {
      hours: null,     // TODO: opening times not supplied yet
      name: 'The Dome', near: 'Justice Fountain', pin: [1001, 740],
      shape: '923,588 1079,589 1080,871 922,871',
      desc: 'The large domed building facing the fountain. Pre-Bar classes are held here.',
      // 'Doom', 'Doum', 'Dom': what phone speech recognition often hears for "Dome" (user, 2026-12-14).
      // Without them "to the doom" matched "Room" (Reading Room) by one letter.
      also: ['Dome', 'Pre-Bar', 'Prebar', 'Auditorium', 'Hall', 'Doom', 'Doum', 'Dom']
    },

    'management-car-park': {
      name: 'Management Car Park', near: 'Administration Block', pin: [713, 637],
      open: true,
      shape: '693,486 733,486 733,788 693,788',
      desc: 'Reserved parking for management, screened by the planted line behind it.',
      also: ['Reserved parking', 'Staff parking']
    },

    'services-block': {
      hours: null,     // TODO: opening times not supplied yet
      name: 'Services Block', near: 'Management Car Park', pin: [624, 730],
      shape: '603,704 644,704 644,868 603,868',
      desc: 'Three service units in a row, north to south (top to bottom on the map), along the western path.',
      rooms: ['Printing Press, north section (top on the map)', 'Transport Unit, middle section', 'Works Department Office, south section (bottom on the map)'],
      also: ['Printing', 'Transport', 'Works']
    },

    'southern-student-services': {
      hours: null,     // TODO: opening times not supplied yet
      name: 'Southern Student Services', near: 'Services Block', pin: [683, 916],
      shape: '618,880 748,880 748,949 618,949',
      desc: 'Three student services in a row, running west to east (left to right on the map) across the block.',
      rooms: ['Cafeteria, west end (left on the map)', 'SRC Secretariat, centre of the block', 'Bookshop, east end (right on the map)'],
      also: ['Cafeteria', 'SRC', 'Bookshop', 'Books', 'Student services']
    }
  },

  /**
   * ask — how students actually phrase what they are looking for.
   * Each line sends a phrase to a building (and, optionally, one listing in it
   * or a service point). Search tries these first, so "pay fees" lands on the
   * Finance Unit instead of needing to know the word "Finance".
   * `nearest` on a service line adds one result standing for every point of
 * that service: it opens the list of them all, with distances from where the
 * route starts. The map has no GPS, so nothing says "near you".
 * Every target below comes from the places and services in this file; add
   * lines as real student questions come in. Nothing is invented here.
   */
  ask: [
    { say: ['pay fees', 'school fees', 'fees', 'bursar', 'accounts', 'finance', 'finance unit', 'finance office'], place: 'administration-block', room: 'Finance Unit, ground floor, in the long rectangular wing' },
    { say: ['registry', 'register', 'registration', 'registrar', 'transcript', 'results', 'student records'], place: 'administration-block', room: 'Registry, ground floor' },
    { say: ['help desk', 'enquiries', 'information desk'], place: 'administration-block', room: 'Help Desk, ground floor' },
    { say: ['deputy registrar'], place: 'administration-block', room: "Deputy Registrar's Office, ground floor" },
    { say: ['staff room', 'common room'], place: 'administration-block', room: 'Staff Common Room, ground floor' },
    { say: ['part 2', 'part two class', 'part two lecture'], place: 'administration-block', room: 'Part Two Classroom, first floor, up the stairs in the walkway between the two parts of the block' },
    { say: ['post call', 'postcall'], place: 'administration-block', room: 'Post Call Classroom, first floor' },
    { say: ['short course', 'short courses', 'event', 'events', 'programme', 'program', 'hall above finance'], place: 'administration-block', room: 'Hall, first floor, above the Finance Unit wing, up the stairs in the walkway between the two parts of the block (short courses and events are sometimes held here)' },
    { say: ['part 1', 'part one class', 'part one lecture', 'first year'], place: 'library-block', room: 'Part One Classroom, first floor' },
    { say: ['library', 'books to borrow', 'study', 'reading'], place: 'library-block', room: 'Main Library, third floor' },
    { say: ['quiet place to read', 'reading room'], place: 'library-block', room: 'Reading Room, third floor, the same floor as the Main Library, up the stairs in the walkway between the second and third hexagonal sections' },
    { say: ['wifi', 'internet', 'it help', 'computer', 'password reset', 'dti'], place: 'library-block', room: 'IT Office (DTI), first floor' },
    { say: ['librarian', 'chief librarian', 'library office', 'head librarian'], place: 'library-block', room: "Librarian's Office, third floor, the same floor as the Main Library" },
    { say: ['hod', 'head of department', 'lecturer office'], place: 'library-block', room: 'HOD Offices, ground floor' },
    { say: ['glc', 'general legal council', 'legal council'], place: 'library-block', room: 'General Legal Council (GLC), second floor' },
    { say: ['pre-bar', 'pre bar', 'prebar class', 'big hall', 'lecture hall'], place: 'the-dome' },
    { say: ['buy books', 'bookshop', 'textbook', 'stationery'], place: 'southern-student-services', room: 'Bookshop, east end (right on the map)' },
    { say: ['src', 'student union', 'student representative'], place: 'southern-student-services', room: 'SRC Secretariat, centre of the block' },
    { say: ['cafeteria', 'snack', 'cheap food'], place: 'southern-student-services', room: 'Cafeteria, west end (left on the map)' },
    { say: ['eat', 'food', 'lunch', 'breakfast', 'hungry', 'canteen', 'chop bar'], place: 'canteen' },
    { say: ['print', 'printing', 'photocopy'], place: 'services-block', room: 'Printing Press, north section (top on the map)' },
    { say: ['transport', 'bus', 'shuttle'], place: 'services-block', room: 'Transport Unit, middle section' },
    { say: ['works', 'maintenance', 'repair'], place: 'services-block', room: 'Works Department Office, south section (bottom on the map)' },
    { say: ['procurement', 'purchasing'], place: 'washroom-stores-block', room: 'Procurement Unit, upper floor, at the back of the block, opposite the Stores Unit, up the stairs from the path between the Canteen and this block' },
    { say: ['stores', 'store room', 'stores unit', 'stores and procurement'], place: 'washroom-stores-block', room: 'Stores Unit, upper floor, at the back of the block, opposite the Procurement Unit, up the stairs from the path between the Canteen and this block' },
    { say: ['security', 'gate', 'checkpoint', 'visitor'], place: 'main-entrance' },
    { say: ['ramp', 'wheelchair', 'step free', 'disabled access', 'lift'], place: 'disability-path' },
    { say: ['park', 'parking', 'car'], place: 'main-car-park' },
    { say: ['fountain', 'statue', 'landmark', 'scales of justice'], place: 'justice-fountain' },
    { say: ['clinic', 'nurse', 'doctor', 'sick', 'first aid', 'medical', 'hospital'], service: 'clinic', point: 'clinic' },
    { say: ['toilet', 'washroom', 'restroom', 'wc', 'bathroom', 'loo'], service: 'washroom', point: 'wc-main', nearest: 'All washrooms' }
  ],

  /**
   * groups — places of the same kind that the assistant shows together, each
   * with its distance, nearest first ("canteen", "food", "lunch" lists both
   * places to eat). `about` is one line telling them apart; it only restates
   * what the place's own description and listings already say.
   */
  groups: {
    food: {
      members: [
        { place: 'canteen', about: 'The campus canteen: meals and refreshments through the day.' },
        { place: 'southern-student-services', room: 'Cafeteria, west end (left on the map)', about: 'In the Southern Student Services block, at its west end (left on the map), next to the SRC Secretariat.' }
      ]
    }
  },

  services: {
    clinic: {
      name: 'Clinic', tone: 'red', button: 'btnClinic',
      points: [{
        key: 'clinic', name: 'Campus Clinic', parent: 'canteen', pin: [904, 364],
        shape: '879,322 930,322 931,371 878,371',
        desc: 'First aid and campus health services.',
        hours: null,     // TODO: opening times not supplied yet
        // Where it is only. How to get there is written from the route itself.
        where: 'Under the same roof as the Canteen, at the south end of the block (the bottom on the map), facing the Library & Academic Block.'
      }]
    },

    washroom: {
      name: 'Washrooms', tone: 'blue', button: 'btnWc',
      points: [
        {
          key: 'wc-main', name: 'Main Washroom', parent: 'washroom-stores-block', pin: [1012, 368],
          desc: 'The main student washroom block.',
          where: 'Ground floor of the Main Washroom & Stores Block, at the end of the path that runs behind the Library & Academic Block.'
        },
        {
          key: 'wc-east', name: 'East Wing Washroom', parent: 'library-block', pin: [1036, 418],
          desc: 'Washroom in the Library & Academic Block.',
          where: 'Ground floor, in the third (east, right on the map) of the block’s three hexagonal sections.',
          indoor: true
        },
        {
          key: 'wc-west', name: 'West Wing Washroom', parent: 'library-block', pin: [872, 450],
          desc: 'Washroom in the Library & Academic Block.',
          where: 'West end of the block (left on the map), on the upper floors: up the stairs inside, or without stairs from the Disability Access Path.',
          upstairs: true
        }
      ]
    }
  }
};
