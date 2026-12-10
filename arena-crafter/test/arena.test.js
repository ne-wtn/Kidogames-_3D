// Run with `npm test`. Path-finding, building rules, bot behaviour and waves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Grid, N, WALL, CRATE, PAD, idx, cellCentre, toCell, GATES } from '../src/grid.js';
import { Bot, waveList, TOTAL_WAVES, resolveCells } from '../src/bots.js';

test('cells and world positions round-trip', () => {
  for (const [cx, cz] of [[0, 0], [5, 17], [N - 1, N - 1]]) {
    const [x, z] = cellCentre(cx, cz);
    assert.deepEqual(toCell(x, z), [cx, cz]);
  }
});

test('flow field walks around a wall', () => {
  const g = new Grid();
  for (let z = 2; z < 20; z++) g.set(10, z, WALL);
  const f = g.field(15, 10, false);
  assert.ok(Number.isFinite(f[idx(5, 10)]));
  // The way around is longer than the straight line (10 cells).
  assert.ok(f[idx(5, 10)] > 12, `distance ${f[idx(5, 10)]}`);
  // Following nextStep never enters the wall and reaches the target.
  let c = [5, 10];
  for (let k = 0; k < 100 && !(c[0] === 15 && c[1] === 10); k++) {
    c = g.nextStep(f, c[0], c[1]);
    assert.ok(c, 'stuck');
    assert.notEqual(g.get(c[0], c[1]), WALL);
  }
  assert.deepEqual(c, [15, 10]);
});

test('walled-in player: hard field unreachable, soft field goes through walls', () => {
  const g = new Grid();
  for (let x = 9; x <= 13; x++) for (let z = 9; z <= 13; z++) if (x === 9 || x === 13 || z === 9 || z === 13) g.set(x, z, WALL);
  assert.equal(g.field(11, 11, false)[idx(2, 2)], Infinity);
  assert.ok(Number.isFinite(g.field(11, 11, true)[idx(2, 2)]));
});

test('no diagonal corner-cutting between two blocks', () => {
  const g = new Grid();
  g.set(5, 6, CRATE);
  g.set(6, 5, CRATE);
  const f = g.field(6, 6, false);
  assert.notDeepEqual(g.nextStep(f, 5, 5), [6, 6]);
});

test('build rules: not on gates, not on occupied or taken cells', () => {
  const g = new Grid();
  const [gx, gz] = GATES[0];
  assert.equal(g.canBuild(gx, gz), false);
  assert.equal(g.canBuild(3, 3, [[3, 3]]), false);
  assert.equal(g.canBuild(3, 3), true);
  g.set(3, 3, PAD);
  assert.equal(g.canBuild(3, 3), false);
  assert.equal(g.canBuild(-1, 3), false);
});

test('line of sight is blocked by walls', () => {
  const g = new Grid();
  const [ax, az] = cellCentre(4, 10), [bx, bz] = cellCentre(14, 10);
  assert.ok(g.lineClear(ax, az, bx, bz));
  g.set(9, 10, WALL);
  assert.equal(g.lineClear(ax, az, bx, bz), false);
});

test('a turret can see out of its own cell', () => {
  const g = new Grid();
  g.set(4, 10, 4 /* TURRET */);
  const [ax, az] = cellCentre(4, 10), [bx, bz] = cellCentre(12, 10);
  assert.ok(g.lineClear(ax, az, bx, bz));
});

function ctxFor(g, px, pz) {
  const [tx, tz] = toCell(px, pz);
  const shots = [], chews = [];
  return { grid: g, hard: g.field(tx, tz, false), soft: g.field(tx, tz, true), px, pz,
    chew: (cx, cz, d) => chews.push([cx, cz, d]), shots, chews };
}

test('rusher reaches the player around a wall', () => {
  const g = new Grid();
  for (let z = 4; z < 20; z++) g.set(12, z, WALL);
  const [px, pz] = cellCentre(18, 12);
  const b = new Bot('rusher', ...cellCentre(5, 12));
  const ctx = ctxFor(g, px, pz);
  for (let k = 0; k < 60 * 20 && Math.hypot(b.x - px, b.z - pz) > 1.5; k++) b.update(1 / 60, ctx);
  assert.ok(Math.hypot(b.x - px, b.z - pz) <= 1.5, `ended ${b.x.toFixed(1)},${b.z.toFixed(1)}`);
  assert.equal(ctx.chews.length, 0, 'should go around, not chew');
});

test('tank smashes through instead of going around', () => {
  const g = new Grid();
  for (let z = 0; z < N; z++) g.set(12, z, WALL);
  const b = new Bot('tank', ...cellCentre(9, 12));
  const ctx = ctxFor(g, ...cellCentre(16, 12));
  for (let k = 0; k < 600; k++) b.update(1 / 60, ctx);
  assert.ok(ctx.chews.length > 0);
  assert.ok(ctx.chews.every(([cx]) => cx === 12));
});

test('blaster stops and shoots when it has a clear shot in range', () => {
  const g = new Grid();
  const b = new Bot('blaster', ...cellCentre(4, 12));
  const ctx = ctxFor(g, ...cellCentre(9, 12)); // 10 m away
  let shots = 0;
  for (let k = 0; k < 60 * 5; k++) if (b.update(1 / 60, ctx) === 'shoot') shots++;
  assert.ok(shots >= 2, `shots ${shots}`);
  const [px, pz] = cellCentre(9, 12);
  assert.ok(Math.hypot(b.x - px, b.z - pz) > 5.5, 'keeps its distance');
});

test('bodies are pushed out of blocks', () => {
  const g = new Grid();
  g.set(10, 10, WALL);
  const [x, z] = cellCentre(10, 10);
  const e = { x: x - 1.2, z };
  resolveCells(e, 0.5, g);
  assert.ok(e.x <= x - 1.5 + 1e-9, `x ${e.x}`);
});

test('waves grow and end with a boss wave', () => {
  let prev = 0;
  for (let n = 1; n <= TOTAL_WAVES; n++) {
    const w = waveList(n);
    assert.ok(w.length > prev, `wave ${n}`);
    prev = w.length;
    if (n < 4) assert.ok(!w.includes('tank'));
  }
  assert.ok(waveList(TOTAL_WAVES).filter((t) => t === 'tank').length >= 3);
});
