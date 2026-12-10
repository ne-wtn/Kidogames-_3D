// Room layout and the three nights. Pure data: no three.js.
//
// Units are metres at the ACTION FIGURE's scale: the hero is 1.2 m tall, so real furniture
// is scaled up 6x (a 2.25 m bed becomes 13.5 m long). Positions are (x, z) on the floor;
// x runs left->right, z runs back wall (-18) -> front (+18).

export const ROOM = { minX: -24, maxX: 24, minZ: -18, maxZ: 18, wallHeight: 22 };
export const K = 6; // furniture scale

// model: file in models/, at: [x, z], rot: yaw in radians, height: target height in metres
// (null = just scale by K). blocksView: furniture tall enough to hide you from robots.
export const FURNITURE = [
  { model: 'bed', at: [-18.5, -11.2], rot: 0 },
  { model: 'chest-of-drawers', at: [-8, -15.9], rot: 0 },
  { model: 'arc-floor-lamp', at: [-13.5, -16], rot: 0, light: true },
  { model: 'office-desk', at: [6, -15.6], rot: 0 },
  { model: 'dorm-desk-chair', at: [6.5, -10.8], rot: Math.PI },
  { model: 'dorm-desk-chair', at: [-15, 1], rot: 2.2 },   // a hiding spot on the left
  { model: 'alcove-bookcase', at: [17, -17], rot: 0 },
  { model: 'dorm-wardrobe', at: [21.4, 2], rot: -Math.PI / 2 },
  { model: 'cat-tree', at: [-20.5, 11], rot: 0.4 },
  { model: 'ball-bin', at: [-4, 14.5], rot: 0 },
  { model: 'area-rug', at: [1, 1.5], rot: 0 },
  { model: 'exercise-book-stack', at: [-2.4, -13.6], rot: 0.3 },
  { model: 'exercise-book-stack', at: [10.5, 9], rot: 1.1 },
];

export const TOYBOX = { at: [17.5, 13.5], rot: -0.3 }; // where toys go back (and where you respawn)
export const START = [13.5, 14.5];

// Grapple anchors: spots on top of furniture. The game finds their height by ray-casting
// down onto the real model, so these are only (x, z).
export const ANCHORS = [
  [-18.5, -8],   // bed
  [-8, -15.6],   // drawers
  [3.5, -15.4],  // desk left
  [8.5, -15.4],  // desk right
  [6.5, -10.2],  // chair seat
  [-15, 1],      // left chair seat
  [17, -16.4],   // bookcase top
  [21.4, 2],     // wardrobe top
  [-20.5, 11],   // cat tree top
  [-4, 14.5],    // ball bin
];

// Toys you can carry: model file + height when placed in the room.
export const TOYS = {
  'beach-ball': 1.3,
  'skateboard': 0.9,
  'owlbear-miniature': 1.4,
  'guitar': 2.2,
  'spring-rider': 1.8,
};

/*
 * Guards:
 *  robot - a robot vacuum. Sees along the floor; can't see up onto furniture tops.
 *  cat   - naps, wakes up when it hears noise; sees you on low furniture too.
 *  drone - hovers high with a searchlight circle on the ground; sees everything it lights.
 * route: waypoints [x, z]; pause: seconds spent looking around at each waypoint.
 */
export const LEVELS = [
  {
    name: 'Night 1: The Patrol',
    hint: 'Sneak past the robot vacuum. Hide under the desk or a chair if it gets close.',
    toys: [
      { toy: 'beach-ball', at: [2, 1.5] },
      { toy: 'skateboard', at: [6, -15.5], floor: true },
      { toy: 'owlbear-miniature', at: [-18.5, -12] },
    ],
    guards: [
      { type: 'robot', route: [[-8, -5], [11, -5], [11, 8], [-8, 8]], pause: 1.2 },
    ],
    decoys: 1,
    par: 90,
  },
  {
    name: 'Night 2: Double Shift',
    hint: 'Two robots now. Press Q to throw a wind-up decoy and lure them away.',
    toys: [
      { toy: 'guitar', at: [8.5, -15.5] },
      { toy: 'spring-rider', at: [-8, -15.7] },
      { toy: 'beach-ball', at: [14, -12], floor: true },
      { toy: 'owlbear-miniature', at: [21.4, 2] },
    ],
    guards: [
      { type: 'robot', route: [[-9, -4], [12, -4], [12, 9], [-9, 9]], pause: 1 },
      { type: 'robot', route: [[-12, -7], [15, -7]], pause: 2 },
    ],
    decoys: 2,
    par: 150,
  },
  {
    name: 'Night 3: The Cat Wakes',
    hint: 'The cat sleeps... until you make noise. The drone sees everything it lights up.',
    toys: [
      { toy: 'owlbear-miniature', at: [-20.5, 11] },
      { toy: 'guitar', at: [17, -16.4] },
      { toy: 'skateboard', at: [-18.5, -8] },
      { toy: 'spring-rider', at: [-4, 14.5] },
      { toy: 'beach-ball', at: [0, -13], floor: true },
    ],
    guards: [
      { type: 'robot', route: [[-9, -4], [12, -4], [12, 9], [-9, 9]], pause: 1 },
      { type: 'cat', route: [[-14, 7], [-2, 4], [8, 12], [-10, 12]], pause: 2.5, sleep: [-13, 6] },
      { type: 'drone', route: [[-14, -3], [14, -3], [14, 10], [-14, 10]], pause: 0.5 },
    ],
    decoys: 3,
    par: 210,
  },
];
