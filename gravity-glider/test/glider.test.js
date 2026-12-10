// Run with `npm test`. Checks the pure logic: surface math, flips, and course fairness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HALF, SLAB_HALF, pointOn, heightAbove, lateralOn, opposite, screenLeft, screenRight, boxOnSurface } from '../src/frame.js';
import { Track, SEG, LANES, KINDS } from '../src/track.js';
import { Rider } from '../src/player.js';

const stats = { steer: 11, gravity: 55, sideHop: 12 };
const always = () => true;

test('pointOn / heightAbove / lateralOn round-trip on every surface', () => {
  for (let s = 0; s < 4; s++) {
    for (const u of [-4, 0, 2.5]) {
      for (const h of [0, 1.5]) {
        const p = pointOn(s, u, h);
        assert.ok(Math.abs(heightAbove(s, p) - h) < 1e-9);
        assert.ok(Math.abs(lateralOn(s, p) - u) < 1e-9);
      }
    }
  }
  assert.deepEqual(pointOn(0, 0), [0, -HALF]);
  assert.deepEqual(pointOn(1, 0), [HALF, 0]); // right wall
});

test('screen left/right walls match the right vector', () => {
  for (let s = 0; s < 4; s++) {
    // The screen-right wall is the one far along this surface's right vector.
    const far = pointOn(s, HALF, 2);
    assert.ok(heightAbove(screenRight(s), far) < 0.01 + 0, `surface ${s}`);
    const near = pointOn(s, -HALF, 2);
    assert.ok(heightAbove(screenLeft(s), near) < 0.01, `surface ${s}`);
  }
});

test('boxOnSurface stands on the surface', () => {
  const b = boxOnSurface(0, 0, 1, 2);
  assert.deepEqual(b, { minX: -1, maxX: 1, minY: -HALF, maxY: -HALF + 2 });
});

function fly(rider, maxSteps = 400) {
  for (let i = 0; i < maxSteps; i++) {
    const ev = rider.update(1 / 120, 20, 0, always);
    if (ev) return ev;
  }
  return null;
}

test('flipping to the opposite surface lands on it at the same lane', () => {
  const r = new Rider(stats);
  r.u = 2; r.p = pointOn(0, 2);
  assert.ok(r.flip(opposite(0)));
  const ev = fly(r);
  assert.equal(ev?.type, 'land');
  assert.equal(r.surface, 2);
  assert.ok(Math.abs(r.p[0] - 2) < 0.05, `x = ${r.p[0]}`);
  assert.ok(ev.airTime > 0.3 && ev.airTime < 1, `air time ${ev.airTime}`);
});

test('flipping to a wall arcs up and lands on the wall, not in the corner', () => {
  for (let s = 0; s < 4; s++) {
    const r = new Rider(stats);
    r.surface = s; r.from = s; r.u = 0; r.p = pointOn(s, 0);
    r.flip(screenRight(s));
    const ev = fly(r);
    assert.equal(ev?.type, 'land');
    assert.equal(r.surface, screenRight(s));
    assert.ok(Math.abs(r.u) < SLAB_HALF - 1, `surface ${s} landed at u=${r.u}`);
  }
});

test('riding into a gap makes you fall out unless you flip', () => {
  const gap = (s, d) => !(s === 0 && d > 5);
  const r = new Rider(stats);
  let ev = null;
  for (let i = 0; i < 400 && !ev; i++) ev = r.update(1 / 120, 20, 0, gap);
  assert.equal(ev?.type, 'fell');

  const r2 = new Rider(stats);
  ev = null;
  for (let i = 0; i < 400 && !ev; i++) {
    if (r2.d > 4.5 && r2.surface === 0) r2.flip(2);
    ev = r2.update(1 / 120, 20, 0, gap);
  }
  assert.equal(ev?.type, 'land');
  assert.equal(r2.surface, 2);
});

test('course fairness over many seeds', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const t = new Track(seed);
    let prevFree = null;
    for (let i = 0; i < 160; i++) {
      const seg = t.get(i);
      const clear = [0, 1, 2, 3].filter(
        (s) => seg.present[s] && !seg.obstacles.some((o) => o.s === s && o.kind === 'barrier'),
      );
      assert.ok(clear.length >= 2, `seed ${seed} seg ${i}: only ${clear.length} clear surfaces`);
      for (const o of seg.obstacles) {
        assert.ok(seg.present[o.s], `seed ${seed} seg ${i}: obstacle on a gap`);
        assert.ok(o.d >= seg.d0 && o.d < seg.d0 + SEG);
      }
      // No obstacle slot blocks all three lanes.
      for (let s = 0; s < 4; s++) {
        const bySlot = new Map();
        for (const o of seg.obstacles.filter((o) => o.s === s && o.kind !== 'barrier')) {
          bySlot.set(o.d, (bySlot.get(o.d) ?? 0) + 1);
        }
        for (const n of bySlot.values()) assert.ok(n <= 2, `seed ${seed} seg ${i}: slot fully blocked`);
      }
      // Rings never overlap an obstacle on the same surface.
      for (const ring of seg.rings.filter((r) => !r.air)) {
        for (const o of seg.obstacles.filter((o) => o.s === ring.s)) {
          const near = Math.abs(ring.d - o.d) < o.depth / 2 + 0.6;
          assert.ok(!near, `seed ${seed} seg ${i}: ring inside obstacle`);
        }
      }
    }
    void prevFree;
  }
});

test('the scripted opening teaches steer, flip, then walls', () => {
  const t = new Track(7);
  const prompts = [];
  for (let i = 0; i < 13; i++) if (t.get(i).prompt) prompts.push(t.get(i).prompt);
  assert.deepEqual(prompts, ['steer', 'flip', 'air', 'walls']);
  assert.equal(t.get(11).present[0], false);
  assert.equal(t.get(10).warn[0], true); // the segment before the gap glows red
  assert.ok(LANES.length === 3 && KINDS.barrier.hw === SLAB_HALF);
});
