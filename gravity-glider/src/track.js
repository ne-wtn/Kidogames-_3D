// Course generator. Pure data, no three.js, so `npm test` can check it.
//
// LESSON (procedural generation): the course is cut into 24 m segments. Each segment says
// which of the 4 surfaces exist (a missing one is a GAP you must flip away from), and lists
// obstacles, boost pads, rings and floating rocks. Generation is SEEDED: the same seed
// always builds the same course, which makes bugs reproducible and lets the tests sweep
// many seeds.
//
// FAIRNESS RULES the tests check:
//   1. At least two surfaces in every segment are present and have no full-width barrier.
//   2. An obstacle "slot" never blocks all three lanes of a surface.
//   3. The free lane only moves by one lane between slots, so steering can always reach it.
import { SLAB_HALF, pointOn, FLOOR, CEILING, RIGHT_WALL, LEFT_WALL } from './frame.js';

export const SEG = 24;                // segment length in metres
export const LANES = [-2.6, 0, 2.6];  // lateral positions obstacles and rings snap to
export const SLOTS = [6, 18];         // where in a segment obstacles may stand
export const OPENING = 13;            // segments 0..12 are the scripted tutorial run

// Obstacle shapes: half-width across the surface, height, and depth along the course.
export const KINDS = {
  column:  { hw: 1.0, h: 2.6, depth: 1.6 },
  spire:   { hw: 0.75, h: 3.2, depth: 1.3 },
  crystal: { hw: 0.95, h: 2.2, depth: 1.4 },
  barrier: { hw: SLAB_HALF, h: 2.8, depth: 1.2 }, // full-width wall: you must flip
};

// mulberry32: a tiny, fast, seedable random number generator.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const clampLane = (i) => Math.max(0, Math.min(2, i));

export class Track {
  constructor(seed = 1) {
    this.random = rng(seed);
    this.segments = [];
    this.freeLane = [1, 1, 1, 1]; // per surface: the lane kept open at the last slot
  }

  /** Segment i (generated on demand, in order, then cached). */
  get(i) {
    while (this.segments.length <= i) this.segments.push(this.#make(this.segments.length));
    return this.segments[i];
  }

  /** Is surface s solid at course distance d? */
  presentAt(s, d) {
    if (d < 0) return true;
    return this.get(Math.floor(d / SEG)).present[s];
  }

  #empty(i) {
    return {
      i, d0: i * SEG,
      present: [true, true, true, true],
      warn: [false, false, false, false], // true = the NEXT segment has a gap on this surface
      obstacles: [], pads: [], rings: [], floaters: [],
      prompt: null,
    };
  }

  #make(i) {
    const seg = i < OPENING ? this.#opening(i) : this.#random(i);
    // Warn on the previous segment: its far end glows red where a gap starts.
    if (i > 0) {
      const prev = this.segments[i - 1];
      for (let s = 0; s < 4; s++) prev.warn[s] = prev.present[s] && !seg.present[s];
    }
    return seg;
  }

  // ---- The scripted first 13 segments: teach steer, flip, then wall-flip. ----
  #opening(i) {
    const seg = this.#empty(i);
    const d0 = seg.d0;
    const ob = (s, lane, off, kind) =>
      seg.obstacles.push({ s, u: LANES[lane], d: d0 + off, kind, ...KINDS[kind] });
    const train = (s, lane, from, n = 4) => {
      for (let k = 0; k < n; k++) seg.rings.push(surfaceRing(s, LANES[lane], d0 + from + k * 2.5));
    };
    switch (i) {
      case 2: seg.prompt = 'steer'; break;
      case 3: train(FLOOR, 2, 8); break;
      case 4: ob(FLOOR, 1, 6, 'column'); ob(FLOOR, 2, 6, 'crystal'); train(FLOOR, 0, 10); break;
      case 5: ob(FLOOR, 0, 18, 'spire'); seg.pads.push({ s: FLOOR, u: LANES[1], d: d0 + 2 }); break;
      case 6: seg.prompt = 'flip'; break;
      case 7:
        seg.obstacles.push({ s: FLOOR, u: 0, d: d0 + 14, kind: 'barrier', ...KINDS.barrier });
        train(CEILING, 1, 4);
        break;
      case 8: seg.rings.push(airRing(0, 0, d0 + 12)); seg.prompt = 'air'; break;
      case 9:
        seg.obstacles.push({ s: CEILING, u: 0, d: d0 + 14, kind: 'barrier', ...KINDS.barrier });
        train(FLOOR, 1, 6);
        break;
      case 10: seg.prompt = 'walls'; break;
      case 11:
        seg.present[FLOOR] = false;
        seg.present[CEILING] = false;
        train(RIGHT_WALL, 1, 8);
        train(LEFT_WALL, 1, 8);
        break;
      default: break;
    }
    return seg;
  }

  // ---- Everything after the opening: random, getting harder with distance. ----
  #random(i) {
    const r = this.random;
    const seg = this.#empty(i);
    const d0 = seg.d0;
    const lv = Math.min(1, (i - OPENING) / 70); // 0 = easy .. 1 = hardest (about 1.7 km in)
    const prevGaps = this.segments[i - 1].present.filter((p) => !p).length;

    // Gaps: up to 1 early, up to 2 later, rarer right after a gap segment.
    let gapChance = (0.14 + 0.22 * lv) * (prevGaps ? 0.4 : 1);
    const maxGaps = lv > 0.4 ? 2 : 1;
    for (let g = 0; g < maxGaps && r() < gapChance; g++) {
      const open = [0, 1, 2, 3].filter((s) => seg.present[s]);
      seg.present[pick(r, open)] = false;
      gapChance *= 0.5;
    }

    // Barrier: one full-width wall, only if two clear surfaces would still remain.
    const clear = () => [0, 1, 2, 3].filter((s) => seg.present[s] && !seg.obstacles.some((o) => o.s === s && o.kind === 'barrier'));
    if (r() < 0.12 + 0.16 * lv && clear().length > 2) {
      const s = pick(r, clear());
      seg.obstacles.push({ s, u: 0, d: d0 + 12, kind: 'barrier', ...KINDS.barrier });
    }

    // Obstacles in slots. Each slot keeps one lane free, next to the previous free lane.
    const kinds = ['column', 'spire', 'crystal'];
    for (let s = 0; s < 4; s++) {
      if (!seg.present[s] || seg.obstacles.some((o) => o.s === s)) continue;
      for (const off of SLOTS) {
        if (r() > 0.3 + 0.4 * lv) continue;
        const free = clampLane(this.freeLane[s] + Math.floor(r() * 3) - 1);
        this.freeLane[s] = free;
        const others = [0, 1, 2].filter((l) => l !== free);
        const count = lv > 0.35 && r() < 0.5 ? 2 : 1;
        for (const lane of others.sort(() => r() - 0.5).slice(0, count)) {
          const kind = pick(r, kinds);
          seg.obstacles.push({ s, u: LANES[lane], d: d0 + off, kind, ...KINDS[kind] });
        }
      }
    }

    // Ring trains sit between the slots (8..16 m), where no obstacle can be.
    const rideable = clear();
    if (r() < 0.65) {
      const s = pick(r, rideable);
      const lane = Math.floor(r() * 3);
      for (let k = 0; k < 4; k++) seg.rings.push(surfaceRing(s, LANES[lane], d0 + 8.5 + k * 2.2));
    }
    // Boost pad just after the segment start.
    if (r() < 0.3) seg.pads.push({ s: pick(r, rideable), u: pick(r, LANES), d: d0 + 1 });

    // Air ring: only reachable by flipping across the tube at the right moment.
    let air = null;
    if (r() < 0.45) {
      const l = pick(r, LANES);
      air = r() < 0.5 ? [l, 0] : [0, l];
      seg.rings.push(airRing(air[0], air[1], d0 + 12));
    }
    // Floating rocks: mid-air hazards you can only hit while flipping.
    if (lv > 0.2 && r() < 0.25 + 0.35 * lv) {
      let x, y, tries = 0;
      do {
        x = (r() * 2 - 1) * 3;
        y = (r() * 2 - 1) * 3;
      } while (air && Math.hypot(x - air[0], y - air[1]) < 3 && ++tries < 10);
      seg.floaters.push({ x, y, d: d0 + pick(r, SLOTS), r: 0.95 });
    }
    return seg;
  }
}

function surfaceRing(s, u, d) {
  const [x, y] = pointOn(s, u, 1.1);
  return { x, y, d, air: false, s };
}

function airRing(x, y, d) {
  return { x, y, d, air: true };
}
