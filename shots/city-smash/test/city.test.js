import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCity, LAUNCHER_CLEARANCE, MAX_BLOCKS } from '../src/city.js';
import { makeTestScene } from '../src/testScene.js';

const key = (x, y, z) => `${x},${y},${z}`;
const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

test('same seed gives deep-equal output, different seeds give different output', () => {
  assert.deepEqual(generateCity(42), generateCity(42));
  assert.notDeepEqual(generateCity(1), generateCity(2));
});

test('blocks follow the Block contract and no two blocks share a cell', () => {
  for (const seed of [1, 2, 3]) {
    const { blocks } = generateCity(seed);
    const cells = new Set();
    blocks.forEach((block, index) => {
      assert.equal(block.id, index);
      for (const axis of ['x', 'y', 'z']) assert.ok(Number.isInteger(block[axis]), `seed ${seed} block ${index} ${axis}=${block[axis]}`);
      assert.ok(block.y >= 0);
      assert.ok(Number.isInteger(block.color) && block.color >= 0 && block.color <= 0xffffff);
      const k = key(block.x, block.y, block.z);
      assert.ok(!cells.has(k), `seed ${seed}: two blocks share cell ${k}`);
      cells.add(k);
    });
  }
});

test('block count is within maxBlocks and each building within maxBuildingBlocks', () => {
  const countPer = (city) => {
    const counts = new Map();
    for (const b of city.blocks) counts.set(b.buildingId, (counts.get(b.buildingId) ?? 0) + 1);
    return counts;
  };
  for (const [seed, options] of [[1, undefined], [2, { maxBlocks: 5000 }], [3, { maxBuildingBlocks: 400 }], [4, { maxBlocks: 3000, maxBuildingBlocks: 800 }]]) {
    const city = generateCity(seed, options);
    const { maxBlocks = MAX_BLOCKS, maxBuildingBlocks = 3000 } = options ?? {};
    assert.ok(city.blocks.length <= maxBlocks, `seed ${seed}: ${city.blocks.length} blocks > ${maxBlocks}`);
    const counts = countPer(city);
    for (const building of city.buildings) {
      assert.equal(counts.get(building.id), building.blockCount, `building ${building.id} blockCount metadata`);
      assert.ok(building.blockCount <= maxBuildingBlocks, `seed ${seed}: building ${building.id} has ${building.blockCount} > ${maxBuildingBlocks}`);
    }
  }
});

test('every building is face-connected to y = 0 within itself', () => {
  for (const seed of [1, 2, 3]) {
    const { blocks, buildings } = generateCity(seed);
    for (const building of buildings) {
      const mine = blocks.filter((b) => b.buildingId === building.id);
      const cells = new Set(mine.map((b) => key(b.x, b.y, b.z)));
      const queue = mine.filter((b) => b.y === 0).map((b) => [b.x, b.y, b.z]);
      assert.ok(queue.length > 0, `seed ${seed} building ${building.id} has no ground blocks`);
      const seen = new Set(queue.map((c) => key(...c)));
      while (queue.length) {
        const [x, y, z] = queue.pop();
        for (const [dx, dy, dz] of FACES) {
          const k = key(x + dx, y + dy, z + dz);
          if (cells.has(k) && !seen.has(k)) {
            seen.add(k);
            queue.push([x + dx, y + dy, z + dz]);
          }
        }
      }
      assert.equal(seen.size, cells.size, `seed ${seed} building ${building.id}: ${cells.size - seen.size} blocks not connected to the ground`);
    }
  }
});

test('no two buildings have face-adjacent blocks (streets separate them)', () => {
  for (const seed of [1, 2, 3]) {
    const { blocks } = generateCity(seed);
    const owner = new Map(blocks.map((b) => [key(b.x, b.y, b.z), b.buildingId]));
    for (const b of blocks) {
      for (const [dx, dy, dz] of FACES) {
        const other = owner.get(key(b.x + dx, b.y + dy, b.z + dz));
        assert.ok(other === undefined || other === b.buildingId, `seed ${seed}: blocks of buildings ${b.buildingId} and ${other} touch at ${key(b.x, b.y, b.z)}`);
      }
    }
  }
});

test('no block lies within the launcher clearance zone', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { blocks, launcher } = generateCity(seed);
    for (const b of blocks) {
      // Nearest point of the block's cell to the launcher, horizontally.
      const nx = Math.max(b.x, Math.min(launcher.position.x, b.x + 1));
      const nz = Math.max(b.z, Math.min(launcher.position.z, b.z + 1));
      const dist = Math.hypot(nx - launcher.position.x, nz - launcher.position.z);
      assert.ok(dist > LAUNCHER_CLEARANCE, `seed ${seed}: block ${b.id} at (${b.x},${b.z}) is ${dist.toFixed(1)} from the launcher`);
    }
  }
});

test('buildings of 3x3 or larger are hollow (have empty interior cells)', () => {
  for (const seed of [1, 2, 3]) {
    const { blocks, buildings } = generateCity(seed);
    const cells = new Set(blocks.map((b) => key(b.x, b.y, b.z)));
    for (const b of buildings.filter((b) => b.width >= 3 && b.depth >= 3)) {
      let empty = 0;
      for (let y = 0; y < b.height; y++)
        for (let z = b.z + 1; z < b.z + b.depth - 1; z++)
          for (let x = b.x + 1; x < b.x + b.width - 1; x++) if (!cells.has(key(x, y, z))) empty++;
      assert.ok(empty > 0, `seed ${seed}: building ${b.id} (${b.width}x${b.depth}x${b.height}) has no empty interior cell`);
    }
  }
});

test('each of 10 seeds produces at least 8 buildings', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { buildings } = generateCity(seed);
    assert.ok(buildings.length >= 8, `seed ${seed}: only ${buildings.length} buildings`);
  }
});

test('launcher has the same shape as the test scene launcher and sits at the origin facing +x', () => {
  const expected = makeTestScene().launcher;
  const { launcher, blocks } = generateCity(7);
  const shape = (v) => ({ position: Object.keys(v.position), target: Object.keys(v.target), keys: Object.keys(v) });
  assert.deepEqual(shape(launcher), shape(expected));
  assert.deepEqual(launcher.position, expected.position);
  for (const v of [...Object.values(launcher.position), ...Object.values(launcher.target)]) assert.ok(Number.isFinite(v));
  assert.ok(launcher.target.x > launcher.position.x, 'target is in front of the launcher (+x)');
  assert.ok(Math.min(...blocks.map((b) => b.x)) > launcher.position.x);
});

test('bad seeds and options throw with a clear message', () => {
  for (const bad of [1.5, '3', NaN, undefined, null, Infinity]) {
    assert.throws(() => generateCity(bad), /seed must be an integer/, `seed ${String(bad)}`);
  }
  assert.throws(() => generateCity(1, { maxBlocks: 0 }), /maxBlocks must be a positive integer/);
  assert.throws(() => generateCity(1, { maxBuildingBlocks: 2.5 }), /maxBuildingBlocks must be a positive integer/);
});

test('cities are dense: buildings cover at least 45% of the ground they stand on', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { blocks } = generateCity(seed);
    const ground = blocks.filter((b) => b.y === 0);
    const span = (axis) => Math.max(...ground.map((b) => b[axis])) - Math.min(...ground.map((b) => b[axis])) + 1;
    const coverage = ground.length / (span('x') * span('z')); // the ground floor is a full slab
    assert.ok(coverage >= 0.45, `seed ${seed}: only ${(coverage * 100).toFixed(0)}% covered`);
  }
});
