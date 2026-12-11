import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bringDown, dropMotion, toppleMotion, largestBuildingId, DROP_TUMBLE, TOPPLE_SPEED } from '../src/collapse.js';

const fixedRand = (value) => () => value;
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);

test('a dropped chunk is not pushed, and tumbles within +-DROP_TUMBLE', () => {
  const values = [0, 1, 0.5];
  let i = 0;
  const motion = dropMotion(() => values[i++])({ x: 3, y: 9, z: 4 });
  assert.deepEqual(motion.velocity, { x: 0, y: 0, z: 0 });
  assert.deepEqual(motion.angularVelocity, { x: -DROP_TUMBLE, y: DROP_TUMBLE, z: 0 });
});

// A 1x1 column of blocks standing at x = 4..5, on a floor at y = 2 held up at (1.5, 0.5): it should fall toward +x.
const column = [0, 1, 2, 3].map((i) => ({ id: i, x: 4, y: 2 + i, z: 0, buildingId: 0 }));
const leaning = { ids: [0, 1, 2, 3], y: 2, support: { x: 1.5, z: 0.5 } };

test('a toppling section falls away from its support, faster the higher up', () => {
  const motion = toppleMotion(leaning, column, fixedRand(0.5));
  const low = motion({ x: 4.5, y: 3, z: 0.5 });
  const high = motion({ x: 4.5, y: 12, z: 0.5 });
  close(low.velocity.x, 1 * TOPPLE_SPEED, 'low vx');
  close(high.velocity.x, 10 * TOPPLE_SPEED, 'high vx');
  close(high.velocity.z, 0, 'no sideways motion');
  assert.ok(high.velocity.y < 0, 'the far side goes down');
});

test('every chunk of a toppling section turns together, as one rigid piece', () => {
  const motion = toppleMotion(leaning, column, fixedRand(0.5));
  const a = { x: 4.5, y: 5, z: 0.5 };
  const b = { x: 6.5, y: 15, z: 3.5 };
  const ma = motion(a);
  const mb = motion(b);
  assert.deepEqual(ma.angularVelocity, mb.angularVelocity);
  // Rigid motion never changes the distance between two points: relative velocity is perpendicular to the line joining them.
  const along = (mb.velocity.x - ma.velocity.x) * (b.x - a.x) + (mb.velocity.y - ma.velocity.y) * (b.y - a.y) + (mb.velocity.z - ma.velocity.z) * (b.z - a.z);
  close(along, 0, 'stretch rate');
});

test('a section balanced over its support still topples, in a random direction', () => {
  const balanced = { ...leaning, support: { x: 4.5, z: 0.5 } };
  const top = { x: 4.5, y: 12, z: 0.5 };
  const east = toppleMotion(balanced, column, fixedRand(0))(top).velocity;
  const south = toppleMotion(balanced, column, fixedRand(0.25))(top).velocity;
  close(east.x, 10 * TOPPLE_SPEED, 'angle 0 goes +x');
  close(south.z, 10 * TOPPLE_SPEED, 'a quarter turn goes +z');
});

test('bringDown lets every section go with its own motion, and returns all the ids', () => {
  const calls = [];
  const physics = { releaseAsChunks: (ids, { impulseFor }) => calls.push({ ids, motion: impulseFor({ x: 4.5, y: 12, z: 0.5 }) }) };
  const ids = bringDown({ dropped: [0], toppled: [{ ...leaning, ids: [1, 2, 3] }] }, { physics, blocks: column, rand: fixedRand(0.5) });
  assert.deepEqual(ids, [0, 1, 2, 3]);
  assert.deepEqual(calls.map((c) => c.ids), [[0], [1, 2, 3]]);
  assert.equal(calls[0].motion.velocity.x, 0, 'dropped');
  assert.ok(calls[1].motion.velocity.x > 0, 'toppled');
  calls.length = 0;
  assert.deepEqual(bringDown({ dropped: [], toppled: [] }, { physics, blocks: column, rand: fixedRand(0.5) }), []);
  assert.equal(calls.length, 0, 'nothing to bring down');
});

test('collapse motion rejects bad input loudly', () => {
  assert.throws(() => dropMotion(0.5), /rand to be a function/);
  assert.throws(() => toppleMotion(leaning, column, 0.5), /rand to be a function/);
  assert.throws(() => toppleMotion({ ...leaning, ids: [] }, column, fixedRand(0.5)), /no blocks/);
});

test('largestBuildingId picks the building with the most blocks (lowest id on a tie)', () => {
  const b = (id, buildingId) => ({ id, x: id, y: 0, z: 0, buildingId });
  assert.equal(largestBuildingId([b(0, 3), b(1, 5), b(2, 5), b(3, 3), b(4, 5)]), 5);
  assert.equal(largestBuildingId([b(0, 2), b(1, 1)]), 1);
  assert.throws(() => largestBuildingId([]), /no blocks/);
});
