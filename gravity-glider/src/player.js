// The rider's movement in the tube's cross-section. Pure math, no three.js.
//
// LESSON: forward motion and cross-section motion are kept separate. Forward is just a
// distance `d` growing with speed. Everything interesting (riding a surface, flying across
// after a gravity flip) happens in the 2D cross-section `p = [x, y]`, which is why the
// whole game can be reasoned about with a 2D drawing of a square.
import { SLAB_HALF, upOf, rightOf, pointOn, heightAbove, lateralOn, opposite } from './frame.js';

export const EDGE = SLAB_HALF - 0.4; // furthest you can steer from a platform's centre line

export class Rider {
  /** stats come from the chosen hover-board (see boards.js). */
  constructor(stats) {
    this.stats = stats;
    this.reset();
  }

  reset() {
    this.surface = 0;      // the surface gravity currently pulls toward
    this.from = 0;         // the surface we last stood on (for the flip animation)
    this.u = 0;            // lateral position while grounded
    this.p = pointOn(0, 0);
    this.v = [0, 0];       // cross-section velocity while airborne
    this.grounded = true;
    this.airTime = 0;
    this.d = 0;            // distance travelled down the course
    this.cooldown = 0;     // short lock-out so one key press is one flip
  }

  /**
   * Point gravity at surface `target`. From the ground you get a hop: small when flipping
   * straight across (gravity does the work), big when flipping to a wall, so you arc up
   * the side instead of scraping along the floor into the corner.
   */
  flip(target) {
    if (this.cooldown > 0 || target === this.surface) return false;
    if (this.grounded) {
      const [ux, uy] = upOf(this.surface);
      const hop = target === opposite(this.surface) ? 2 : this.stats.sideHop;
      this.v = [ux * hop, uy * hop];
      this.from = this.surface;
    }
    this.surface = target;
    this.grounded = false;
    this.airTime = 0;
    this.cooldown = 0.18;
    return true;
  }

  /**
   * Advance by dt seconds. `steer` is -1..1. `present(s, d)` says whether surface s exists
   * at distance d. Returns an event: null, {type:'land', airTime} or {type:'fell'}.
   */
  update(dt, speed, steer, present) {
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.d += speed * dt;
    const s = this.surface;

    if (this.grounded) {
      if (!present(s, this.d)) {
        // Rode off the edge into a gap: keep falling the way gravity points.
        this.grounded = false;
        this.airTime = 0;
        this.v = [0, 0];
        return null;
      }
      this.u = Math.max(-EDGE, Math.min(EDGE, this.u + steer * this.stats.steer * dt));
      this.p = pointOn(s, this.u);
      return null;
    }

    // Airborne: gravity toward the target surface, plus a little air control.
    this.airTime += dt;
    const [ux, uy] = upOf(s);
    const [rx, ry] = rightOf(s);
    const g = this.stats.gravity;
    this.v[0] += (-ux * g + rx * steer * 14) * dt;
    this.v[1] += (-uy * g + ry * steer * 14) * dt;
    this.p[0] += this.v[0] * dt;
    this.p[1] += this.v[1] * dt;

    // The other three sides are solid walls you slide along (unless there is a gap).
    for (let k = 0; k < 4; k++) {
      if (k === s || !present(k, this.d)) continue;
      const h = heightAbove(k, this.p);
      if (h < 0.35) {
        const [kx, ky] = upOf(k);
        this.p[0] += kx * (0.35 - h);
        this.p[1] += ky * (0.35 - h);
        const into = this.v[0] * kx + this.v[1] * ky;
        if (into < 0) { this.v[0] -= kx * into; this.v[1] -= ky * into; }
      }
    }

    const h = heightAbove(s, this.p);
    // Land only if we are not already deep below the surface (falling out of a gap that
    // just ended must not teleport you back up onto it).
    if (h <= 0 && h > -1 && present(s, this.d)) {
      this.grounded = true;
      this.u = Math.max(-EDGE, Math.min(EDGE, lateralOn(s, this.p)));
      this.p = pointOn(s, this.u);
      this.v = [0, 0];
      this.from = s;
      return { type: 'land', airTime: this.airTime };
    }
    // Fallen out of the tube through a gap?
    for (let k = 0; k < 4; k++) {
      if (heightAbove(k, this.p) < -2.5) return { type: 'fell' };
    }
    return null;
  }

  /** Centre of the rider's body (for hit tests): 0.7 m above the feet, along "up". */
  get body() {
    const [ux, uy] = upOf(this.surface);
    return [this.p[0] + ux * 0.7, this.p[1] + uy * 0.7];
  }
}
