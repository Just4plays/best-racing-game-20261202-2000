// cars.js — the three original cars of Sirkuit Senja and the three
// rival drivers. Each car trades speed, acceleration, braking and grip
// differently, so the pick on the title screen is a real choice:
// the Kancil is light and darts through the S-curves, the Garuda GT is
// the all-rounder, and the Komodo V8 is a straight-line hammer that
// has to brake early for the hairpin.

export const CAR_TYPES = [
  {
    id: 'kancil',
    name: 'Kancil',
    blurb: 'Ringan & lincah — raja tikungan S',
    body: '#e9b83d',
    trim: '#7a4d12',
    topSpeed: 302,
    acceleration: 218,
    braking: 305,
    grip: 9.6,
    steerRate: 2.85,
    driftGrip: 3.1,
  },
  {
    id: 'garuda',
    name: 'Garuda GT',
    blurb: 'Seimbang di semua sektor',
    body: '#c9403d',
    trim: '#5e1614',
    topSpeed: 332,
    acceleration: 198,
    braking: 282,
    grip: 8.8,
    steerRate: 2.6,
    driftGrip: 2.8,
  },
  {
    id: 'komodo',
    name: 'Komodo V8',
    blurb: 'Tercepat di trek lurus, rem lebih awal',
    body: '#2e7d5b',
    trim: '#123527',
    topSpeed: 362,
    acceleration: 232,
    braking: 246,
    grip: 8.1,
    steerRate: 2.38,
    driftGrip: 2.45,
  },
];

// Rival drivers: a name, a car, a pace factor (fraction of the car's
// corner speed they dare use) and how much they wander off the ideal
// line. Raka is the benchmark, Bimo the one you catch in the corners.
export const RIVALS = [
  { name: 'Raka', carId: 'garuda', pace: 0.985, wander: 7, nerve: 0.92 },
  { name: 'Sinta', carId: 'komodo', pace: 0.955, wander: 13, nerve: 0.85 },
  { name: 'Bimo', carId: 'kancil', pace: 0.925, wander: 19, nerve: 0.78 },
];

export function carById(id) {
  return CAR_TYPES.find((c) => c.id === id) ?? CAR_TYPES[0];
}
