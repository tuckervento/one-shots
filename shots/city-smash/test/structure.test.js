import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStructure, SUPPORT_THRESHOLD } from '../src/structure.js';

// Synthetic structures. Blocks are appended to one array so ids stay equal to indices.
function makeCity() {
  const blocks = [];
  const add = (buildingId, x, y, z) => {
    blocks.push({ id: blocks.length, x, y, z, buildingId, color: 0x888888 });
    return blocks.length - 1;
  };
  return { blocks, add };
}

// Solid w×d footprint, h layers tall, at (ox, 0, oz). Returns nothing; blocks are added in place.
function addSolid(city, buildingId, ox, oz, w, d, h) {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let z = 0; z < d; z++) city.add(buildingId, ox + x, y, oz + z);
}

// Hollow building: perimeter ring every layer, full slab on layers y % 3 === 0 and the roof.
function addHollow(city, buildingId, ox, oz, w, d, h) {
  for (let y = 0; y < h; y++) {
    const slab = y % 3 === 0 || y === h - 1;
    for (let x = 0; x < w; x++)
      for (let z = 0; z < d; z++) {
        const ring = x === 0 || z === 0 || x === w - 1 || z === d - 1;
        if (slab || ring) city.add(buildingId, ox + x, y, oz + z);
      }
  }
}

const idsAt = (blocks, pred) => blocks.filter(pred).map((b) => b.id);

test('SUPPORT_THRESHOLD defaults to 0.4', () => {
  assert.equal(SUPPORT_THRESHOLD, 0.4);
});

test('removing one mid-wall block makes nothing fall', () => {
  // 6×6 hollow building, 9 layers: slabs at y = 0, 3, 6, 8; ring-only layers between.
  const city = makeCity();
  addHollow(city, 0, 0, 0, 6, 6, 9);
  const structure = createStructure(city.blocks);
  const target = city.blocks.find((b) => b.x === 0 && b.y === 4 && b.z === 2);
  assert.ok(target, 'fixture should have a wall block at (0, 4, 2)');

  const total = city.blocks.length;
  assert.deepEqual(structure.release([target.id]), []);
  assert.equal(structure.frozenCount(), total - 1);
  assert.equal(structure.isFrozen(target.id), false);
});

test('removing a tower\'s entire ground layer makes the whole tower fall', () => {
  // supportThreshold 0 switches the support rule off, so only connectivity can do this.
  const city = makeCity();
  addSolid(city, 0, 0, 0, 3, 3, 5);
  const structure = createStructure(city.blocks, { supportThreshold: 0 });
  const ground = idsAt(city.blocks, (b) => b.y === 0);
  const rest = idsAt(city.blocks, (b) => b.y > 0);

  assert.equal(ground.length, 9);
  assert.deepEqual(structure.release(ground), rest);
  assert.equal(structure.frozenCount(), 0);
});

test('removing the only block linking an overhang makes the overhang fall', () => {
  // A 4-tall column at x = 0 with a 3-block arm sticking out at y = 3 (x = 1..3).
  // The arm touches the column only through the top block (0, 3, 0).
  // supportThreshold 0 isolates connectivity.
  const city = makeCity();
  for (let y = 0; y < 4; y++) city.add(0, 0, y, 0);
  const link = city.blocks.find((b) => b.x === 0 && b.y === 3).id;
  const arm = [1, 2, 3].map((x) => city.add(0, x, 3, 0));
  const structure = createStructure(city.blocks, { supportThreshold: 0 });

  assert.deepEqual(structure.release([link]), arm);
  assert.equal(structure.frozenCount(), 3); // the three lower column blocks
});

test('removing 70% of a middle layer drops that layer and everything above, not below', () => {
  // 5×4 solid tower, 5 layers (20 blocks each). Removing 14 of layer 2 leaves 6 < 0.4 × 20.
  // The leftover blocks stay joined to the ground and to the layers above, so
  // connectivity alone has nothing to do; the support rule must be what drops them.
  const build = () => {
    const city = makeCity();
    addSolid(city, 0, 0, 0, 5, 4, 5);
    const layer2 = idsAt(city.blocks, (b) => b.y === 2);
    return { city, removed: layer2.slice(0, 14) };
  };

  const control = build();
  const withoutSupport = createStructure(control.city.blocks, { supportThreshold: 0 });
  assert.deepEqual(withoutSupport.release(control.removed), [], 'connectivity alone must not collapse this');

  const { city, removed } = build();
  const structure = createStructure(city.blocks);
  const falls = structure.release(removed);
  const expected = idsAt(city.blocks, (b) => b.y >= 2 && !removed.includes(b.id));

  assert.equal(expected.length, 6 + 2 * 20);
  assert.deepEqual(falls, expected);
  for (const b of city.blocks.filter((b) => b.y < 2)) assert.ok(structure.isFrozen(b.id), `block ${b.id} below should stay`);
  assert.equal(structure.frozenCount(), 2 * 20);
});

test('removing 20% of a layer makes nothing fall', () => {
  const city = makeCity();
  addSolid(city, 0, 0, 0, 5, 4, 5);
  const structure = createStructure(city.blocks);
  const removed = idsAt(city.blocks, (b) => b.y === 2).slice(0, 4); // 4 of 20

  assert.deepEqual(structure.release(removed), []);
  assert.equal(structure.frozenCount(), city.blocks.length - 4);
});

test('buildings are independent: collapsing one leaves its neighbour frozen', () => {
  // Two 3×3×5 towers one cell apart (x = 0..2 and x = 4..6), different buildingIds.
  const city = makeCity();
  addSolid(city, 0, 0, 0, 3, 3, 5);
  addSolid(city, 1, 4, 0, 3, 3, 5);
  const structure = createStructure(city.blocks);
  const groundA = idsAt(city.blocks, (b) => b.buildingId === 0 && b.y === 0);
  const aboveA = idsAt(city.blocks, (b) => b.buildingId === 0 && b.y > 0);
  const towerB = idsAt(city.blocks, (b) => b.buildingId === 1);

  assert.deepEqual(structure.release(groundA), aboveA);
  assert.equal(structure.frozenCount(), towerB.length);
  for (const id of towerB) assert.ok(structure.isFrozen(id), `neighbour block ${id} should stay frozen`);
});

test('the result is a fixpoint: nothing further falls, and the state is stable', () => {
  // Hollow building, 6×6×9. Release a whole wall segment of one ring layer to
  // trigger a cascade, then check the remaining frozen set from first principles.
  const city = makeCity();
  addHollow(city, 0, 0, 0, 6, 6, 9);
  const structure = createStructure(city.blocks);
  const removed = idsAt(city.blocks, (b) => b.y === 1 && (b.x === 0 || b.z === 0 || b.x === 5));
  const falls = structure.release(removed);
  assert.ok(falls.length > 0, 'fixture should cascade');

  assert.deepEqual(structure.release(falls), [], 'releasing the result again adds nothing');
  assert.deepEqual(structure.release([]), []);

  // Independent check: every remaining frozen block reaches y = 0 through frozen neighbours...
  const frozenBlocks = city.blocks.filter((b) => structure.isFrozen(b.id));
  const cells = new Set(frozenBlocks.map((b) => `${b.x},${b.y},${b.z}`));
  const seen = new Set(frozenBlocks.filter((b) => b.y === 0).map((b) => `${b.x},${b.y},${b.z}`));
  const queue = [...seen];
  while (queue.length) {
    const [x, y, z] = queue.pop().split(',').map(Number);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const k = `${x + dx},${y + dy},${z + dz}`;
      if (cells.has(k) && !seen.has(k)) { seen.add(k); queue.push(k); }
    }
  }
  assert.equal(seen.size, cells.size, 'every remaining frozen block is connected to the ground');
  // ...and no layer is below the support threshold.
  for (let y = 0; y < 9; y++) {
    const original = city.blocks.filter((b) => b.y === y).length;
    const left = frozenBlocks.filter((b) => b.y === y).length;
    assert.ok(left === 0 ? true : left >= SUPPORT_THRESHOLD * original, `layer ${y}: ${left} of ${original}`);
  }
  assert.equal(structure.frozenCount(), frozenBlocks.length);
});

test('one release on a 20,000-block multi-building structure finishes in < 50 ms', (t) => {
  // 5 hollow 18×18×30 buildings, 20 cells apart (a 2-cell gap).
  const city = makeCity();
  for (let i = 0; i < 5; i++) addHollow(city, i, i * 20, 0, 18, 18, 30);
  assert.ok(city.blocks.length >= 20000, `fixture has ${city.blocks.length} blocks, expected >= 20000`);
  const structure = createStructure(city.blocks);
  // Worst case for one release: knock out the whole ground slab of building 3, so
  // the entire building (~4,800 blocks) falls in one cascade.
  const target = idsAt(city.blocks, (b) => b.buildingId === 3 && b.y === 0);

  const start = performance.now();
  const falls = structure.release(target);
  const elapsed = performance.now() - start;
  t.diagnostic(`release on ${city.blocks.length} blocks took ${elapsed.toFixed(2)} ms (${falls.length} fell)`);
  console.log(`structure perf: release on ${city.blocks.length} blocks took ${elapsed.toFixed(2)} ms (${falls.length} fell)`);
  assert.ok(falls.length > 4000, `expected a real cascade, got ${falls.length} falling`);
  assert.ok(elapsed < 50, `release took ${elapsed.toFixed(2)} ms, expected < 50 ms`);
});

test('already-released ids are ignored and unknown ids throw', () => {
  const city = makeCity();
  addSolid(city, 0, 0, 0, 3, 3, 3);
  const structure = createStructure(city.blocks, { supportThreshold: 0 });

  assert.deepEqual(structure.release([13]), []);
  assert.deepEqual(structure.release([13, 13]), []);
  assert.equal(structure.frozenCount(), 26);
  assert.throws(() => structure.release([27]), /unknown block id 27/);
  assert.throws(() => structure.release([-1]), /unknown block id -1/);
  assert.throws(() => structure.release([1.5]), /unknown block id 1.5/);
  assert.equal(structure.frozenCount(), 26, 'a rejected release changes nothing');
  assert.throws(() => structure.isFrozen(99), /unknown block id 99/);
});

test('createStructure rejects malformed input', () => {
  assert.throws(() => createStructure(null), /expected a Block\[\]/);
  assert.throws(() => createStructure([{ id: 1, x: 0, y: 0, z: 0, buildingId: 0, color: 0 }]), /blocks\[0\]\.id === 0/);
  const twin = { x: 0, y: 0, z: 0, buildingId: 0, color: 0 };
  assert.throws(() => createStructure([{ id: 0, ...twin }, { id: 1, ...twin }]), /share cell/);
  assert.throws(() => createStructure([{ id: 0, ...twin, y: -1 }]), /outside the supported range/);
  assert.throws(() => createStructure([], { supportThreshold: 2 }), /supportThreshold/);
});
