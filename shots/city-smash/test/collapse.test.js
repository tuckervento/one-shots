import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapseImpulse, groundLayerIds, buildingCenters, largestBuildingId, COLLAPSE_OUTWARD_SPEED } from '../src/collapse.js';

const fixedRand = (value) => () => value;

test('collapseImpulse pushes a chunk horizontally away from the building axis at the outward speed', () => {
  const { velocity } = collapseImpulse({ x: 13, y: 20, z: 4 }, { x: 10, z: 0 }, fixedRand(0.5));
  // Direction (3, 4) / 5 from the axis, scaled to COLLAPSE_OUTWARD_SPEED, no vertical part.
  assert.ok(Math.abs(velocity.x - (COLLAPSE_OUTWARD_SPEED * 3) / 5) < 1e-12);
  assert.ok(Math.abs(velocity.z - (COLLAPSE_OUTWARD_SPEED * 4) / 5) < 1e-12);
  assert.equal(velocity.y, 0);
});

test('collapseImpulse tumbles within +-tumble per axis, deterministically for the same random sequence', () => {
  const seq = () => { let i = 0; const values = [0, 1 - 1e-9, 0.25]; return () => values[i++ % values.length]; };
  const a = collapseImpulse({ x: 1, z: 0 }, { x: 0, z: 0 }, seq(), { tumble: 0.6 });
  const b = collapseImpulse({ x: 1, z: 0 }, { x: 0, z: 0 }, seq(), { tumble: 0.6 });
  assert.deepEqual(a, b);
  assert.ok(Math.abs(a.angularVelocity.x - -0.6) < 1e-9, `x=${a.angularVelocity.x}`);
  assert.ok(Math.abs(a.angularVelocity.y - 0.6) < 1e-6, `y=${a.angularVelocity.y}`);
  assert.ok(Math.abs(a.angularVelocity.z - -0.3) < 1e-9, `z=${a.angularVelocity.z}`);
});

test('a chunk on the building axis gets no horizontal push', () => {
  const { velocity } = collapseImpulse({ x: 10, y: 5, z: 0 }, { x: 10, z: 0 }, fixedRand(0.5));
  assert.deepEqual(velocity, { x: 0, y: 0, z: 0 });
});

test('groundLayerIds returns exactly the y = 0 ids of one building, and throws for a building with none', () => {
  const blocks = [
    { id: 0, x: 0, y: 0, z: 0, buildingId: 0 },
    { id: 1, x: 1, y: 0, z: 0, buildingId: 0 },
    { id: 2, x: 0, y: 1, z: 0, buildingId: 0 },
    { id: 3, x: 5, y: 0, z: 0, buildingId: 1 },
  ];
  assert.deepEqual(groundLayerIds(blocks, 0), [0, 1]);
  assert.deepEqual(groundLayerIds(blocks, 1), [3]);
  assert.throws(() => groundLayerIds(blocks, 7), /building 7 has no ground-layer blocks/);
});

test('buildingCenters gives each building its footprint center', () => {
  const blocks = [
    { id: 0, x: 0, y: 0, z: 0, buildingId: 0 },
    { id: 1, x: 3, y: 4, z: 1, buildingId: 0 }, // footprint x 0..4, z 0..2
    { id: 2, x: 10, y: 0, z: -2, buildingId: 1 }, // single cell x 10..11, z -2..-1
  ];
  const centers = buildingCenters(blocks);
  assert.deepEqual(centers.get(0), { x: 2, z: 1 });
  assert.deepEqual(centers.get(1), { x: 10.5, z: -1.5 });
  assert.equal(centers.size, 2);
});

test('collapseImpulse rejects bad input loudly', () => {
  const rand = fixedRand(0.5);
  assert.throws(() => collapseImpulse({ x: NaN, z: 0 }, { x: 0, z: 0 }, rand), /chunkCenter/);
  assert.throws(() => collapseImpulse({ x: 0, z: 0 }, null, rand), /buildingCenter/);
  assert.throws(() => collapseImpulse({ x: 0, z: 0 }, { x: 0, z: 0 }, 0.5), /rand to be a function/);
  assert.throws(() => collapseImpulse({ x: 0, z: 0 }, { x: 0, z: 0 }, rand, { outward: -1 }), /outward/);
  assert.throws(() => collapseImpulse({ x: 0, z: 0 }, { x: 0, z: 0 }, rand, { tumble: Infinity }), /tumble/);
});

test('largestBuildingId picks the building with the most blocks (lowest id on a tie)', () => {
  const b = (id, buildingId) => ({ id, x: id, y: 0, z: 0, buildingId });
  assert.equal(largestBuildingId([b(0, 3), b(1, 5), b(2, 5), b(3, 3), b(4, 5)]), 5);
  assert.equal(largestBuildingId([b(0, 2), b(1, 1)]), 1);
  assert.throws(() => largestBuildingId([]), /no blocks/);
});
