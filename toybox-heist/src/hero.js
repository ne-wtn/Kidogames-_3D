// The action figure: movement, jumping, stepping up, sliding along furniture, grappling.
//
// LESSON (a simple character controller):
//   1. Horizontal: steer the velocity toward the wanted direction (acceleration feels nicer
//      than instant speed), move, then push out of anything solid with 8 short rays.
//   2. Vertical: gravity pulls down; a ray finds the ground. Small ledges (the rug, a book)
//      are "stepped up" automatically if they're lower than STEP.
import * as THREE from 'three';
import { ROOM } from './levels.js';

const RADIUS = 0.45;
const STEP = 0.95;     // max height you walk up without jumping
const GRAVITY = 28;
const JUMP = 8.6;      // ~1.3 m jump
const SPEEDS = { crouch: 2.1, walk: 4.4, sprint: 7.2 };
const DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);

export class Hero {
  constructor(room) {
    this.room = room;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.facing = 0;
    this.grounded = true;
    this.crouch = false;
    this.sprint = false;
    this.grapple = null; // {from, to, t}
  }

  place(x, z) {
    this.pos.set(x, this.room.groundAt(x, 40, z), z);
    this.vel.set(0, 0, 0);
    this.grapple = null;
    this.grounded = true;
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }

  startGrapple(anchor) {
    this.grapple = { from: this.pos.clone(), to: anchor.clone(), t: 0 };
    this.vel.set(0, 0, 0);
  }

  /**
   * move: [x, z] wanted direction (length 0..1, already turned to match the camera).
   * Returns events: {landed: fallHeight} when touching down after a fall.
   */
  update(dt, move, wantJump) {
    const ev = {};
    if (this.grapple) {
      // Zip along an arc to the anchor, then land on top of the furniture.
      const g = this.grapple;
      g.t = Math.min(1, g.t + dt / 0.75);
      const e = 1 - Math.pow(1 - g.t, 3);
      this.pos.lerpVectors(g.from, g.to, e);
      this.pos.y += Math.sin(g.t * Math.PI) * 2.2;
      this.facing = Math.atan2(g.to.x - g.from.x, g.to.z - g.from.z);
      if (g.t >= 1) {
        this.grapple = null;
        this.grounded = true;
        ev.landed = 0.5;
      }
      return ev;
    }

    const top = this.crouch ? SPEEDS.crouch : this.sprint ? SPEEDS.sprint : SPEEDS.walk;
    const accel = this.grounded ? 32 : 10;
    const k = Math.min(1, accel * dt / top);
    this.vel.x += (move[0] * top - this.vel.x) * k;
    this.vel.z += (move[1] * top - this.vel.z) * k;
    if (Math.hypot(move[0], move[1]) > 0.1) {
      const want = Math.atan2(move[0], move[1]);
      const d = Math.atan2(Math.sin(want - this.facing), Math.cos(want - this.facing));
      this.facing += d * Math.min(1, dt * 14);
    }

    // Horizontal move + push out of furniture.
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    for (const h of [STEP + 0.05, 1.1]) {
      for (const [dx, dz] of DIRS) {
        const d = this.room.wallDist(this.pos.x, this.pos.y + h, this.pos.z, dx, dz, RADIUS);
        if (d < RADIUS) {
          this.pos.x -= dx * (RADIUS - d);
          this.pos.z -= dz * (RADIUS - d);
          const into = this.vel.x * dx + this.vel.z * dz;
          if (into > 0) { this.vel.x -= dx * into; this.vel.z -= dz * into; }
        }
      }
    }
    this.pos.x = Math.max(ROOM.minX + RADIUS, Math.min(ROOM.maxX - RADIUS, this.pos.x));
    this.pos.z = Math.max(ROOM.minZ + RADIUS, Math.min(ROOM.maxZ - RADIUS, this.pos.z));

    // Vertical.
    if (wantJump && this.grounded) {
      this.vel.y = JUMP;
      this.grounded = false;
      ev.jumped = true;
    }
    const ground = this.room.groundAt(this.pos.x, this.pos.y + STEP, this.pos.z);
    if (this.grounded) {
      if (ground >= this.pos.y - 0.35) {
        this.pos.y = ground; // walk up a step or follow gentle slopes down
      } else {
        this.grounded = false; // walked off an edge
        this.fallFrom = this.pos.y;
        this.vel.y = 0;
      }
    } else {
      if (this.fallFrom === undefined || this.vel.y > 0) this.fallFrom = Math.max(this.fallFrom ?? 0, this.pos.y);
      this.vel.y -= GRAVITY * dt;
      // Bump your head on the underside of furniture.
      if (this.vel.y > 0 && this.room.covered(this.pos.x, this.pos.y + 0.1, this.pos.z, 0.25)) this.vel.y = 0;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y <= ground) {
        ev.landed = (this.fallFrom ?? ground) - ground;
        this.pos.y = ground;
        this.vel.y = 0;
        this.grounded = true;
        this.fallFrom = undefined;
      }
    }
    return ev;
  }
}
