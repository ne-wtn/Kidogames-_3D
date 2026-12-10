// Guard brains: robot vacuums, the cat, the drone. Pure logic, no three.js, so it is tested.
//
// LESSON (finite state machine): each guard is always in exactly one state, and each state
// has one job:
//   patrol      - drive to the next waypoint
//   look        - stop and sweep the head left/right (at a waypoint, or after investigating)
//   investigate - hurry to a point where something was heard or glimpsed
//   alert       - can see you right now: stop and stare (the detection meter is filling)
//   sleep       - cat only: eyes closed, sees nothing, wakes up on noise
// Kids learn to read these states because each one LOOKS different (cone colour, "?", "!", "Zzz").

export const TYPES = {
  robot: { speed: 3.2, rush: 5, turn: 3.2, range: 11, half: 0.6, eye: 1.4, maxSeeY: 2.2, fill: 1.0, hear: 15 },
  cat:   { speed: 2.4, rush: 6.5, turn: 4, range: 13, half: 0.85, eye: 2.6, maxSeeY: 6.5, fill: 1.5, hear: 17 },
  drone: { speed: 3.4, rush: 5, turn: 2.5, range: 0, half: 0, eye: 8, maxSeeY: Infinity, fill: 1.3, hear: 15,
    lightAhead: 3.5, lightRadius: 4.5 },
};

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Yaw that faces from (x,z) toward (tx,tz). Forward for yaw is (sin yaw, cos yaw). */
export const yawTo = (x, z, tx, tz) => Math.atan2(tx - x, tz - z);

export class Guard {
  constructor(def) {
    this.type = def.type;
    this.t = TYPES[def.type];
    this.route = def.route;
    this.pause = def.pause ?? 1;
    this.sleepSpot = def.sleep ?? null;
    this.reset();
  }

  reset() {
    const start = this.sleepSpot ?? this.route[0];
    this.x = start[0];
    this.z = start[1];
    this.i = this.sleepSpot ? 0 : 1 % this.route.length;
    this.yaw = yawTo(this.x, this.z, ...this.route[this.i]);
    this.state = this.sleepSpot ? 'sleep' : 'patrol';
    this.timer = this.sleepSpot ? 10 : 0;
    this.lookBase = this.yaw;
    this.goal = null;
    this.lastSeen = null;
    this.unseen = 0;
    this.loops = 0;
  }

  get forward() { return [Math.sin(this.yaw), Math.cos(this.yaw)]; }

  /** Point on the floor lit by the drone's searchlight. */
  get lightCentre() {
    const [fx, fz] = this.forward;
    return [this.x + fx * this.t.lightAhead, this.z + fz * this.t.lightAhead];
  }

  /**
   * How fast this guard fills the detection meter (per second), 0 if it can't see you.
   * player: {x, y, z, hidden, crouch}. los(ax,ay,az,bx,by,bz) -> true when nothing blocks the line.
   */
  sees(p, los) {
    if (this.state === 'sleep') return 0;
    const dx = p.x - this.x, dz = p.z - this.z;
    const dist = Math.hypot(dx, dz);
    if (p.hidden && dist > 2.5) return 0;

    if (this.type === 'drone') {
      const [cx, cz] = this.lightCentre;
      if (Math.hypot(p.x - cx, p.z - cz) > this.t.lightRadius) return 0;
      return los(this.x, this.t.eye, this.z, p.x, p.y + 0.8, p.z) ? this.t.fill : 0;
    }

    const range = this.t.range * (p.crouch ? 0.6 : 1);
    if (dist > range || p.y > this.t.maxSeeY) return 0;
    if (dist > 1.6) {
      const [fx, fz] = this.forward;
      const cos = (dx * fx + dz * fz) / dist;
      if (cos < Math.cos(this.t.half)) return 0;
    }
    if (!los(this.x, this.t.eye, this.z, p.x, p.y + 0.8, p.z)) return 0;
    return this.t.fill * Math.max(0.35, 1.3 - dist / range);
  }

  /** A noise at (x, z) with loudness radius r. Returns true if this guard reacts. */
  hear(x, z, r) {
    if (Math.hypot(x - this.x, z - this.z) > Math.min(r, this.t.hear)) return false;
    if (this.state === 'alert') return false;
    this.investigate(x, z);
    return true;
  }

  investigate(x, z) {
    this.state = 'investigate';
    this.goal = [x, z];
  }

  /**
   * Advance by dt. `seeing` = whether this guard sees the player this frame.
   * blocked(x0,z0,x1,z1) -> true if furniture is in the way of that step.
   */
  update(dt, seeing, player, blocked = () => false) {
    if (seeing) {
      this.state = 'alert';
      this.lastSeen = [player.x, player.z];
      this.unseen = 0;
    }

    switch (this.state) {
      case 'sleep':
        this.timer -= dt;
        if (this.timer <= 0) this.#nextWaypoint(true);
        break;

      case 'alert':
        this.#turnTo(yawTo(this.x, this.z, ...this.lastSeen), dt * 1.5);
        if (!seeing) {
          this.unseen += dt;
          if (this.unseen > 0.6) this.investigate(...this.lastSeen);
        }
        break;

      case 'investigate':
        if (this.#moveTo(this.goal, this.t.rush, dt, blocked)) this.#startLook(3);
        break;

      case 'patrol':
        if (this.#moveTo(this.route[this.i], this.t.speed, dt, blocked)) this.#startLook(this.pause);
        break;

      case 'look':
        this.timer -= dt;
        this.yaw = this.lookBase + Math.sin((this.lookLen - this.timer) * 2.2) * 0.75;
        if (this.timer <= 0) {
          if (this.goal) { this.goal = null; this.#nearestWaypoint(); } else this.#nextWaypoint(false);
        }
        break;

      case 'tosleep':
        if (this.#moveTo(this.sleepSpot, this.t.speed, dt, blocked)) {
          this.state = 'sleep';
          this.timer = 12;
        }
        break;
    }
  }

  #startLook(seconds) {
    this.state = 'look';
    this.timer = this.lookLen = seconds;
    this.lookBase = this.yaw;
  }

  #nextWaypoint(fromSleep) {
    if (!fromSleep) {
      this.i = (this.i + 1) % this.route.length;
      if (this.i === 0) this.loops++;
      // The cat naps again after each lap of its route.
      if (this.sleepSpot && this.i === 0) { this.state = 'tosleep'; return; }
    }
    this.state = 'patrol';
  }

  #nearestWaypoint() {
    let best = 0, bd = Infinity;
    this.route.forEach(([x, z], k) => {
      const d = Math.hypot(x - this.x, z - this.z);
      if (d < bd) { bd = d; best = k; }
    });
    this.i = best;
    this.state = 'patrol';
  }

  #turnTo(target, dt) {
    const d = wrapAngle(target - this.yaw);
    const step = this.t.turn * dt;
    this.yaw = wrapAngle(this.yaw + Math.max(-step, Math.min(step, d)));
    return Math.abs(d);
  }

  /** Turn toward `goal`, drive when roughly facing it. True when arrived (or stuck). */
  #moveTo(goal, speed, dt, blocked) {
    const dx = goal[0] - this.x, dz = goal[1] - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.4) return true;
    const off = this.#turnTo(yawTo(this.x, this.z, goal[0], goal[1]), dt);
    if (off > 0.6) return false;
    const step = Math.min(dist, speed * dt);
    const nx = this.x + (dx / dist) * step, nz = this.z + (dz / dist) * step;
    if (blocked(this.x, this.z, nx, nz)) return true; // can't get closer: look around here
    this.x = nx;
    this.z = nz;
    return false;
  }
}

/** Detection meter: rises while seen (fastest guard wins), drains when hidden. */
export function stepMeter(meter, rate, dt) {
  if (rate > 0) return Math.min(1, meter + rate * dt);
  return Math.max(0, meter - 0.4 * dt);
}
