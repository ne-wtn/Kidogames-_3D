// The tunnel's four "floors", as plain 2D math (no three.js, so it can be unit-tested).
//
// LESSON: the course is a square tube running along -Z. Looking down the tube you only
// care about the 2D cross-section (x, y). Each of the four sides is a surface you can
// ride on. A surface is described by two unit vectors in that cross-section:
//   up    - points from the surface into the tube (the way your head points)
//   right - points to the right of your screen while you ride that surface
// Gravity always pulls along -up of the surface you are heading for.
//
//            ceiling (2)
//          +-----------+
//  left    |           |   right wall (1)
//  wall(3) |     o     |
//          +-----------+
//              floor (0)

export const HALF = 6;       // half-width of the tube in metres: the tube is 12 m x 12 m
export const SLAB_HALF = 4;  // each surface is an 8 m wide platform, so the corners stay open to the sky
export const FLOOR = 0, RIGHT_WALL = 1, CEILING = 2, LEFT_WALL = 3;

// Integer tables avoid floating-point noise from sin/cos at exact right angles.
const UP = [[0, 1], [-1, 0], [0, -1], [1, 0]];
const RIGHT = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export const mod4 = (n) => ((n % 4) + 4) % 4;
export const upOf = (s) => UP[mod4(s)];
export const rightOf = (s) => RIGHT[mod4(s)];

/** Camera roll for a surface: rolling by this angle puts that surface at the bottom of the screen. */
export const rollOf = (s) => mod4(s) * (Math.PI / 2);

/** The surface on the opposite side / on the screen's left / on the screen's right. */
export const opposite = (s) => mod4(s + 2);
export const screenLeft = (s) => mod4(s + 3);
export const screenRight = (s) => mod4(s + 1);

/** Cross-section point that sits `height` above surface `s`, `u` metres along its right vector. */
export function pointOn(s, u, height = 0) {
  const [ux, uy] = upOf(s);
  const [rx, ry] = rightOf(s);
  const k = -HALF + height;
  return [ux * k + rx * u, uy * k + ry * u];
}

/** Height of point p above surface s (0 = touching it, HALF = tube centre, negative = through it). */
export function heightAbove(s, p) {
  const [ux, uy] = upOf(s);
  return p[0] * ux + p[1] * uy + HALF;
}

/** Position along surface s's right vector. */
export function lateralOn(s, p) {
  const [rx, ry] = rightOf(s);
  return p[0] * rx + p[1] * ry;
}

/**
 * Turns a box that stands on surface s into an axis-aligned rectangle in the cross-section.
 * The box is centred at lateral position u, is 2*hw wide and `h` tall.
 * Every surface is axis-aligned, so the result is always a plain min/max rectangle.
 */
export function boxOnSurface(s, u, hw, h) {
  const a = pointOn(s, u - hw, 0);
  const b = pointOn(s, u + hw, h);
  return {
    minX: Math.min(a[0], b[0]), maxX: Math.max(a[0], b[0]),
    minY: Math.min(a[1], b[1]), maxY: Math.max(a[1], b[1]),
  };
}

/**
 * Shortest signed angle from a to b (radians). Used so the camera rolls 90 degrees the short
 * way instead of spinning 270 degrees the long way round.
 */
export function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
