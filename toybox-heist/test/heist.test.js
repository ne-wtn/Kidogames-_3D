// Run with `npm test`. Checks guard vision, the guard state machine and the level data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Guard, stepMeter, yawTo } from '../src/guards.js';
import { LEVELS, ROOM, ANCHORS, TOYS, START, TOYBOX } from '../src/levels.js';

const clear = () => true;
const wall = () => false;
const player = (x, z, extra = {}) => ({ x, y: 0, z, hidden: false, crouch: false, ...extra });

function robotFacing(x, z, tx, tz) {
  const g = new Guard({ type: 'robot', route: [[x, z], [tx, tz]] });
  g.x = x; g.z = z; g.yaw = yawTo(x, z, tx, tz);
  return g;
}

test('robot sees you in front, not behind, not through furniture', () => {
  const g = robotFacing(0, 0, 0, 10);
  assert.ok(g.sees(player(0, 6), clear) > 0, 'in front');
  assert.equal(g.sees(player(0, -6), clear), 0, 'behind');
  assert.equal(g.sees(player(0, 6), wall), 0, 'blocked line of sight');
  assert.equal(g.sees(player(9, 3), clear), 0, 'outside the cone');
  assert.equal(g.sees(player(0, 20), clear), 0, 'too far');
});

test('crouching shrinks the range; hiding under furniture hides you', () => {
  const g = robotFacing(0, 0, 0, 10);
  assert.ok(g.sees(player(0, 9), clear) > 0);
  assert.equal(g.sees(player(0, 9, { crouch: true }), clear), 0);
  assert.equal(g.sees(player(0, 5, { hidden: true }), clear), 0);
  assert.ok(g.sees(player(0, 1.5, { hidden: true }), clear) > 0, 'too close to hide');
});

test('robots cannot see up onto furniture, the cat can see low furniture', () => {
  const r = robotFacing(0, 0, 0, 10);
  assert.equal(r.sees(player(0, 5, { y: 4.5 }), clear), 0);
  const c = new Guard({ type: 'cat', route: [[0, 0], [0, 10]] });
  c.state = 'patrol'; c.x = 0; c.z = 0; c.yaw = 0;
  assert.ok(c.sees(player(0, 5, { y: 4.5 }), clear) > 0);
});

test('closer means faster detection', () => {
  const g = robotFacing(0, 0, 0, 10);
  assert.ok(g.sees(player(0, 3), clear) > g.sees(player(0, 9), clear));
});

test('drone sees whatever is in its searchlight circle', () => {
  const d = new Guard({ type: 'drone', route: [[0, 0], [0, 10]] });
  d.x = 0; d.z = 0; d.yaw = 0;
  const [cx, cz] = d.lightCentre;
  assert.ok(d.sees(player(cx, cz, { y: 5 }), clear) > 0, 'even on furniture');
  assert.equal(d.sees(player(cx + 8, cz), clear), 0);
});

test('sleeping cat sees nothing and wakes up on noise', () => {
  const c = new Guard({ type: 'cat', route: [[0, 0], [5, 5]], sleep: [0, 0] });
  assert.equal(c.state, 'sleep');
  assert.equal(c.sees(player(0, 2), clear), 0);
  assert.ok(c.hear(3, 3, 10));
  assert.equal(c.state, 'investigate');
});

test('patrol -> investigate a noise -> look around -> back to the route', () => {
  const g = new Guard({ type: 'robot', route: [[0, 0], [10, 0]], pause: 0.5 });
  assert.equal(g.state, 'patrol');
  g.hear(0, 6, 20);
  const p = player(100, 100);
  let saw = new Set();
  for (let k = 0; k < 2000; k++) { g.update(1 / 60, false, p); saw.add(g.state); }
  assert.ok(saw.has('investigate') && saw.has('look') && saw.has('patrol'), [...saw].join(','));
});

test('seeing you makes a guard stare, then go check where you were', () => {
  const g = robotFacing(0, 0, 0, 10);
  g.update(0.1, true, player(0, 5));
  assert.equal(g.state, 'alert');
  for (let k = 0; k < 60; k++) g.update(1 / 60, false, player(0, 5));
  assert.equal(g.state, 'investigate');
  assert.deepEqual(g.goal, [0, 5]);
});

test('detection meter fills while seen and drains while hidden', () => {
  let m = 0;
  for (let k = 0; k < 30; k++) m = stepMeter(m, 1, 1 / 60);
  assert.ok(m > 0.45 && m < 0.55);
  for (let k = 0; k < 120; k++) m = stepMeter(m, 0, 1 / 60);
  assert.equal(m, 0);
});

test('level data stays inside the room', () => {
  const inRoom = ([x, z]) => x > ROOM.minX && x < ROOM.maxX && z > ROOM.minZ && z < ROOM.maxZ;
  assert.ok(inRoom(START) && inRoom(TOYBOX.at));
  for (const a of ANCHORS) assert.ok(inRoom(a));
  for (const L of LEVELS) {
    for (const t of L.toys) { assert.ok(inRoom(t.at)); assert.ok(TOYS[t.toy], t.toy); }
    for (const g of L.guards) for (const w of g.route) assert.ok(inRoom(w), `${L.name} waypoint`);
    const names = L.toys.map((t) => t.toy);
    assert.equal(new Set(names).size, names.length, `${L.name}: duplicate toy`);
  }
});
