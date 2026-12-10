// Bot brains and the wave list. Pure logic (unit-tested).
//
// LESSON (simple behaviours that combine well):
//   rusher  - follows the flow field straight at you, bumps you, bounces off.
//   blaster - walks until it can SEE you from far enough away, then stops and lobs foam balls.
//             Too close? It backs off. Breaking its line of sight with a wall makes it move.
//   tank    - slow and tough; uses the "soft" field, so it walks through your walls by smashing them.
// None of them is clever alone; together they force you to move, build and choose targets.
import { toCell, cellCentre, CELL, HALF, idx } from './grid.js';

export const BOT_TYPES = {
  rusher:  { hp: 2,  speed: 6.0, radius: 0.6, contact: 10, foam: 8,  score: 10, wallDps: 1.5 },
  blaster: { hp: 5,  speed: 3.2, radius: 0.7, contact: 0,  foam: 12, score: 25, wallDps: 1.5,
    range: 12, minRange: 6, fireEvery: 1.7 },
  tank:    { hp: 16, speed: 2.0, radius: 1.2, contact: 20, foam: 25, score: 60, wallDps: 5 },
};

export class Bot {
  constructor(type, x, z) {
    this.type = type;
    this.t = BOT_TYPES[type];
    this.x = x; this.z = z;
    this.vx = 0; this.vz = 0;
    this.hp = this.t.hp;
    this.cooldown = 1 + Math.random();
    this.touch = 0;   // contact-damage cooldown
    this.stun = 0;    // seconds frozen (after a bounce pad)
    this.air = null;  // {t, fromX, fromZ, toX, toZ} while flying off a bounce pad
    this.alive = true;
    this.facing = 0;
    this.chewing = false;
  }

  /**
   * ctx: { grid, hard, soft (distance fields), px, pz (player), shoot(bot), chew(cx, cz, dmg) }
   */
  update(dt, ctx) {
    this.cooldown -= dt;
    this.touch = Math.max(0, this.touch - dt);
    this.chewing = false;
    if (this.air) {
      const a = this.air;
      a.t = Math.min(1, a.t + dt / 0.9);
      this.x = a.fromX + (a.toX - a.fromX) * a.t;
      this.z = a.fromZ + (a.toZ - a.fromZ) * a.t;
      if (a.t >= 1) { this.air = null; this.stun = 0.8; return 'landed'; }
      return null;
    }
    if (this.stun > 0) { this.stun -= dt; this.vx = this.vz = 0; return null; }

    const dx = ctx.px - this.x, dz = ctx.pz - this.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    let wantX = 0, wantZ = 0, event = null;

    if (this.type === 'blaster' && dist <= this.t.range && ctx.grid.lineClear(this.x, this.z, ctx.px, ctx.pz)) {
      // In range with a clear shot: hold position (back off if crowded), face, fire.
      if (dist < this.t.minRange) { wantX = -dx / dist; wantZ = -dz / dist; }
      this.facing = Math.atan2(dx, dz);
      if (this.cooldown <= 0) { this.cooldown = this.t.fireEvery; event = 'shoot'; }
    } else {
      const [cx, cz] = toCell(this.x, this.z);
      const field = this.type === 'tank' || ctx.hard[idx(cx, cz)] === Infinity ? ctx.soft : ctx.hard;
      let tx = ctx.px, tz = ctx.pz;
      if (dist > CELL * 1.5) {
        const next = ctx.grid.nextStep(field, cx, cz);
        if (next) {
          if (ctx.grid.blocking(next[0], next[1])) {
            // Our way is a wall: chew through it.
            ctx.chew(next[0], next[1], this.t.wallDps * dt);
            this.chewing = true;
          }
          [tx, tz] = cellCentre(next[0], next[1]);
        }
      }
      const ex = tx - this.x, ez = tz - this.z, el = Math.hypot(ex, ez) || 1;
      wantX = ex / el; wantZ = ez / el;
      this.facing = Math.atan2(wantX, wantZ);
    }

    const k = Math.min(1, dt * 8);
    this.vx += (wantX * this.t.speed - this.vx) * k;
    this.vz += (wantZ * this.t.speed - this.vz) * k;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    resolveCells(this, this.t.radius, ctx.grid);
    return event;
  }
}

/** Keep a circle out of blocking cells and inside the arena. */
export function resolveCells(e, r, grid) {
  const [cx, cz] = toCell(e.x, e.z);
  for (let gz = cz - 1; gz <= cz + 1; gz++) {
    for (let gx = cx - 1; gx <= cx + 1; gx++) {
      if (!grid.blocking(gx, gz)) continue;
      const minX = gx * CELL - HALF, minZ = gz * CELL - HALF;
      const nx = Math.max(minX, Math.min(minX + CELL, e.x));
      const nz = Math.max(minZ, Math.min(minZ + CELL, e.z));
      const ox = e.x - nx, oz = e.z - nz, d = Math.hypot(ox, oz);
      if (d < r) {
        if (d > 1e-6) { e.x += (ox / d) * (r - d); e.z += (oz / d) * (r - d); }
        else { e.x += r; }
      }
    }
  }
  e.x = Math.max(-HALF + r, Math.min(HALF - r, e.x));
  e.z = Math.max(-HALF + r, Math.min(HALF - r, e.z));
}

/** Push bots apart so they don't stack into one blob. */
export function separate(bots) {
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const a = bots[i], b = bots[j];
      if (a.air || b.air) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = a.t.radius + b.t.radius;
      if (d > 0 && d < min) {
        const push = (min - d) / 2;
        a.x -= (dx / d) * push; a.z -= (dz / d) * push;
        b.x += (dx / d) * push; b.z += (dz / d) * push;
      }
    }
  }
}

export const TOTAL_WAVES = 10;

/** Bot types for wave n (1-based), in spawn order. */
export function waveList(n) {
  const rushers = 3 + n;
  const blasters = Math.floor(n * 0.8);
  const tanks = n >= 4 ? Math.floor((n - 2) / 2) : 0;
  const list = [];
  for (let i = 0; i < rushers; i++) list.push('rusher');
  for (let i = 0; i < blasters; i++) list.splice(Math.floor((i + 1) * list.length / (blasters + 1)) + i, 0, 'blaster');
  for (let i = 0; i < tanks; i++) list.push('tank');
  if (n === TOTAL_WAVES) list.push('tank', 'tank'); // boss wave
  return list;
}
