import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTestScene } from '../src/testScene.js';

test('test scene blocks follow the shared Block contract', () => {
  const { blocks } = makeTestScene();
  const cells = new Set();
  blocks.forEach((block, index) => {
    assert.equal(block.id, index, `block at index ${index} has id ${block.id}`);
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Number.isInteger(block[axis]), `block ${index} ${axis}=${block[axis]} is not an integer`);
    }
    assert.ok(block.y >= 0, `block ${index} is below the ground (y=${block.y})`);
    assert.equal(block.buildingId, 0);
    assert.ok(Number.isInteger(block.color) && block.color >= 0 && block.color <= 0xffffff, `block ${index} color ${block.color} is not 0xRRGGBB`);
    const key = `${block.x},${block.y},${block.z}`;
    assert.ok(!cells.has(key), `two blocks share cell ${key}`);
    cells.add(key);
  });
});

test('test building has 2,544 blocks (enough for a 2,000-block bench)', () => {
  // 24 layers × 52-block perimeter ring + 9 slab/roof layers × 144 interior cells.
  assert.equal(makeTestScene().blocks.length, 24 * 52 + 9 * 144);
});

test('test building is hollow between slabs, with full slab and roof layers', () => {
  const { blocks } = makeTestScene();
  const perLayer = new Map();
  for (const block of blocks) perLayer.set(block.y, (perLayer.get(block.y) ?? 0) + 1);
  for (let y = 0; y < 24; y++) {
    const isSlab = y % 3 === 0 || y === 23;
    // Full 14×14 layer vs. perimeter ring only.
    assert.equal(perLayer.get(y), isSlab ? 14 * 14 : 52, `layer ${y} (${isSlab ? 'slab' : 'ring'})`);
  }
  // A specific interior cell: occupied on a slab layer, empty between slabs.
  const at = (x, y, z) => blocks.some((b) => b.x === x && b.y === y && b.z === z);
  const minX = Math.min(...blocks.map((b) => b.x));
  const minZ = Math.min(...blocks.map((b) => b.z));
  assert.ok(at(minX + 7, 3, minZ + 7), 'interior cell on slab layer 3 should be filled');
  assert.ok(!at(minX + 7, 4, minZ + 7), 'interior cell on layer 4 should be empty');
});

test('test building stands in front of the launcher, which aims at its center', () => {
  const { blocks, launcher } = makeTestScene();
  for (const block of blocks) {
    assert.ok(block.x > launcher.position.x, `block ${block.id} at x=${block.x} is not in front of the launcher`);
  }
  const center = (axis) => (Math.min(...blocks.map((b) => b[axis])) + Math.max(...blocks.map((b) => b[axis])) + 1) / 2;
  assert.deepEqual(launcher.target, { x: center('x'), y: center('y'), z: center('z') });
});
