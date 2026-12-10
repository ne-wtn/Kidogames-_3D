// The arena grid and bot path-finding. Pure logic, no three.js (unit-tested).
//
// LESSON (flow fields): with many bots chasing one player, running A* per bot is wasteful.
// Instead, run ONE Dijkstra search outward from the player's cell. Every cell then knows its
// distance to the player and which neighbour is one step closer. A bot just looks up its cell
// and walks to that neighbour. Change the walls -> recompute once -> every bot re-routes.
//
// Two fields are kept:
//   hard: walls and turrets are impassable (normal bots walk around them)
//   soft: walls cost extra but are passable (tanks smash through; and if you wall yourself in
//         completely, everyone falls back to this and starts chewing on your walls)

export const CELL = 2;     // metres per cell
export const N = 24;       // 24 x 24 cells = 48 m x 48 m arena
export const HALF = (N * CELL) / 2;

export const EMPTY = 0, CRATE = 1, WALL = 2, PAD = 3, TURRET = 4;
const BLOCKING = new Set([CRATE, WALL, TURRET]);

// Spawn gates: the middle of each side.
export const GATES = [[N / 2, 0], [N - 1, N / 2], [N / 2, N - 1], [0, N / 2]];

export const idx = (cx, cz) => cz * N + cx;
export const inside = (cx, cz) => cx >= 0 && cz >= 0 && cx < N && cz < N;
export const toCell = (x, z) => [Math.floor((x + HALF) / CELL), Math.floor((z + HALF) / CELL)];
export const cellCentre = (cx, cz) => [cx * CELL - HALF + CELL / 2, cz * CELL - HALF + CELL / 2];

const NEIGHBOURS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

export class Grid {
  constructor() {
    this.kind = new Uint8Array(N * N);
    this.hp = new Float32Array(N * N);
    this.data = new Array(N * N).fill(null); // per-cell extras (pad direction, turret timer...)
    this.version = 0; // bumps whenever the layout changes, so fields know to recompute
  }

  get(cx, cz) { return inside(cx, cz) ? this.kind[idx(cx, cz)] : CRATE; }
  blocking(cx, cz) { return BLOCKING.has(this.get(cx, cz)); }

  set(cx, cz, kind, hp = 0, data = null) {
    const i = idx(cx, cz);
    this.kind[i] = kind;
    this.hp[i] = hp;
    this.data[i] = data;
    this.version++;
  }

  clear(cx, cz) { this.set(cx, cz, EMPTY); }

  isGate(cx, cz) { return GATES.some(([gx, gz]) => Math.abs(gx - cx) + Math.abs(gz - cz) <= 1); }

  /** Can a piece be built here? (empty, not a gate, not where someone stands) */
  canBuild(cx, cz, occupied = []) {
    if (!inside(cx, cz) || this.get(cx, cz) !== EMPTY || this.isGate(cx, cz)) return false;
    return !occupied.some(([ox, oz]) => ox === cx && oz === cz);
  }

  /**
   * Dijkstra from (tx, tz). soft = walls/turrets passable at extra cost.
   * Returns Float64Array of distances (Infinity = unreachable).
   */
  field(tx, tz, soft) {
    // Float64 on purpose: Float32 rounding made the heap's "stale entry" check skip real nodes.
    const dist = new Float64Array(N * N).fill(Infinity);
    const open = new MinHeap();
    if (!inside(tx, tz)) return dist;
    dist[idx(tx, tz)] = 0;
    open.push(0, idx(tx, tz));
    while (open.size) {
      const [d, i] = open.pop();
      if (d > dist[i]) continue;
      const cx = i % N, cz = (i / N) | 0;
      for (const [dx, dz, step] of NEIGHBOURS) {
        const nx = cx + dx, nz = cz + dz;
        if (!inside(nx, nz)) continue;
        // No cutting corners: a diagonal needs both side cells open.
        if (dx && dz && (this.#cost(cx + dx, cz, soft) === Infinity || this.#cost(cx, cz + dz, soft) === Infinity)) continue;
        const c = this.#cost(nx, nz, soft);
        if (c === Infinity) continue;
        const nd = d + step * c;
        const j = idx(nx, nz);
        if (nd < dist[j]) { dist[j] = nd; open.push(nd, j); }
      }
    }
    return dist;
  }

  #cost(cx, cz, soft) {
    const k = this.get(cx, cz);
    if (k === CRATE) return Infinity;
    if (k === WALL || k === TURRET) return soft ? 7 : Infinity;
    return 1;
  }

  /** The neighbouring cell one step closer to the target, or null if none is better. */
  nextStep(dist, cx, cz) {
    let best = null, bd = dist[idx(cx, cz)];
    for (const [dx, dz] of NEIGHBOURS) {
      const nx = cx + dx, nz = cz + dz;
      if (!inside(nx, nz)) continue;
      if (dx && dz && (this.get(cx + dx, cz) === CRATE || this.get(cx, cz + dz) === CRATE ||
        (dist[idx(cx + dx, cz)] === Infinity) || (dist[idx(cx, cz + dz)] === Infinity))) continue;
      const d = dist[idx(nx, nz)];
      if (d < bd) { bd = d; best = [nx, nz]; }
    }
    return best;
  }

  /** Straight-line visibility between two world points, blocked by crates/walls/turrets. */
  lineClear(ax, az, bx, bz) {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.ceil(len / (CELL * 0.25));
    // The start and end cells never block (a turret must be able to see out of its own cell).
    const [sx, sz] = toCell(ax, az), [ex, ez] = toCell(bx, bz);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const [cx, cz] = toCell(ax + (bx - ax) * t, az + (bz - az) * t);
      if ((cx === sx && cz === sz) || (cx === ex && cz === ez)) continue;
      if (this.blocking(cx, cz)) return false;
    }
    return true;
  }
}

/** Tiny binary heap of [priority, value]. */
class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(p, v) {
    const a = this.a;
    a.push([p, v]);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent][0] <= a[i][0]) break;
      [a[parent], a[i]] = [a[i], a[parent]];
      i = parent;
    }
  }
  pop() {
    const a = this.a, top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/** The fixed crate layout: symmetric cover so every side plays the same. */
export const CRATES = [
  [5, 5], [6, 5], [5, 6],
  [18, 5], [17, 5], [18, 6],
  [5, 18], [6, 18], [5, 17],
  [18, 18], [17, 18], [18, 17],
  [11, 8], [12, 8], [11, 15], [12, 15],
];
