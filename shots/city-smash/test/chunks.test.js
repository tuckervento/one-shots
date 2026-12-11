import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partitionIntoChunks, MAX_CHUNK } from '../src/chunks.js';

// Solid box of cells; ids are indices, like the shared Block contract.
function box(w, h, d, { buildingId = 0, x0 = 0, y0 = 0, z0 = 0, startId = 0 } = {}) {
  const blocks = [];
  for (let y = 0; y < h; y++)
    for (let z = 0; z < d; z++)
      for (let x = 0; x < w; x++)
        blocks.push({ id: startId + blocks.length, x: x0 + x, y: y0 + y, z: z0 + z, buildingId, color: 0xffffff });
  return blocks;
}

// Same construction as testScene.js: perimeter ring every layer, full slab where
// y % slabEvery === 0, roof on the top layer.
function hollowShell(w, d, h, slabEvery) {
  const blocks = [];
  for (let y = 0; y < h; y++) {
    const isSlab = y % slabEvery === 0 || y === h - 1;
    for (let z = 0; z < d; z++)
      for (let x = 0; x < w; x++) {
        const onWall = x === 0 || x === w - 1 || z === 0 || z === d - 1;
        if (!onWall && !isSlab) continue;
        blocks.push({ id: blocks.length, x, y, z, buildingId: 0, color: 0xb8b2a7 });
      }
  }
  return blocks;
}

test('MAX_CHUNK defaults to 5', () => {
  assert.equal(MAX_CHUNK, 5);
});

test('every input block is in exactly one chunk', () => {
  const blocks = hollowShell(12, 12, 15, 3);
  const chunks = partitionIntoChunks(blocks);
  const seen = new Map();
  for (const [i, chunk] of chunks.entries()) {
    for (const id of chunk.ids) {
      assert.ok(!seen.has(id), `block ${id} is in chunks ${seen.get(id)} and ${i}`);
      seen.set(id, i);
    }
  }
  assert.equal(seen.size, blocks.length);
  for (const block of blocks) assert.ok(seen.has(block.id), `block ${block.id} is in no chunk`);
});

test('every chunk is a completely filled box within the size limit', () => {
  for (const maxChunk of [1, 2, MAX_CHUNK]) {
    const blocks = hollowShell(12, 12, 15, 3);
    const byId = new Map(blocks.map((b) => [b.id, b]));
    for (const chunk of partitionIntoChunks(blocks, { maxChunk })) {
      const { min, size } = chunk;
      for (const axis of ['x', 'y', 'z']) {
        assert.ok(size[axis] >= 1 && size[axis] <= maxChunk, `size.${axis}=${size[axis]} exceeds ${maxChunk}`);
      }
      assert.equal(chunk.ids.length, size.x * size.y * size.z, `chunk at ${JSON.stringify(min)} is not completely filled`);
      // Every id sits inside the box, and (with the count above) the ids cover it exactly.
      const cells = new Set();
      for (const id of chunk.ids) {
        const b = byId.get(id);
        assert.ok(b.x >= min.x && b.x < min.x + size.x && b.y >= min.y && b.y < min.y + size.y && b.z >= min.z && b.z < min.z + size.z,
          `block ${id} is outside its chunk box`);
        cells.add(`${b.x},${b.y},${b.z}`);
      }
      assert.equal(cells.size, chunk.ids.length);
    }
  }
});

test('a solid 4x4x4 cube with max 2 gives 8 chunks', () => {
  assert.equal(partitionIntoChunks(box(4, 4, 4), { maxChunk: 2 }).length, 8);
});

test('a 1-thick 6x6 wall with max 3 gives 4 chunks', () => {
  assert.equal(partitionIntoChunks(box(6, 6, 1), { maxChunk: 3 }).length, 4);
});

test('a 12x12x15 hollow shell with floor slabs every 3 layers gives <= 1/4 as many chunks as blocks', (t) => {
  const blocks = hollowShell(12, 12, 15, 3);
  const chunks = partitionIntoChunks(blocks);
  t.diagnostic(`shell: ${blocks.length} blocks -> ${chunks.length} chunks (${(blocks.length / chunks.length).toFixed(2)} blocks/chunk)`);
  assert.ok(chunks.length * 4 <= blocks.length, `${chunks.length} chunks for ${blocks.length} blocks exceeds 1/4`);
});

test('chunks never mix buildings when the input spans two adjacent buildings', () => {
  // Touching 3x3x3 buildings: one chunk would cover both if buildings were ignored.
  const a = box(3, 3, 3, { buildingId: 0 });
  const b = box(3, 3, 3, { buildingId: 1, x0: 3, startId: a.length });
  const blocks = [...a, ...b];
  const byId = new Map(blocks.map((blk) => [blk.id, blk]));
  const chunks = partitionIntoChunks(blocks, { maxChunk: 4 });
  assert.equal(chunks.length, 2);
  for (const chunk of chunks) {
    for (const id of chunk.ids) assert.equal(byId.get(id).buildingId, chunk.buildingId);
  }
  assert.deepEqual(chunks.map((c) => c.buildingId).sort(), [0, 1]);
});

test('ids are ordered by y, then z, then x; non-contiguous input is split at gaps', () => {
  const blocks = [
    { id: 7, x: 0, y: 0, z: 0, buildingId: 0, color: 0 },
    { id: 3, x: 1, y: 0, z: 0, buildingId: 0, color: 0 },
    { id: 9, x: 0, y: 0, z: 1, buildingId: 0, color: 0 },
    { id: 4, x: 1, y: 0, z: 1, buildingId: 0, color: 0 },
    { id: 5, x: 3, y: 0, z: 0, buildingId: 0, color: 0 }, // gap at x=2
  ];
  const chunks = partitionIntoChunks(blocks);
  assert.deepEqual(chunks, [
    { ids: [7, 3, 9, 4], min: { x: 0, y: 0, z: 0 }, size: { x: 2, y: 1, z: 2 }, buildingId: 0 },
    { ids: [5], min: { x: 3, y: 0, z: 0 }, size: { x: 1, y: 1, z: 1 }, buildingId: 0 },
  ]);
});

test('empty input gives no chunks', () => {
  assert.deepEqual(partitionIntoChunks([]), []);
});

test('two blocks in the same cell throw', () => {
  const blocks = [
    { id: 0, x: 1, y: 2, z: 3, buildingId: 0, color: 0 },
    { id: 1, x: 1, y: 2, z: 3, buildingId: 0, color: 0 },
  ];
  assert.throws(() => partitionIntoChunks(blocks), /same cell/);
});

test('a non-positive or non-integer maxChunk throws', () => {
  for (const maxChunk of [0, -1, 1.5, NaN, '2']) {
    assert.throws(() => partitionIntoChunks(box(2, 2, 2), { maxChunk }), /maxChunk must be a positive integer/, `maxChunk=${maxChunk}`);
  }
});

test('two blocks in the same cell throw even when they belong to different buildings', () => {
  const blocks = [
    { id: 0, x: 1, y: 2, z: 3, buildingId: 0, color: 0 },
    { id: 1, x: 1, y: 2, z: 3, buildingId: 1, color: 0 },
  ];
  assert.throws(() => partitionIntoChunks(blocks), /same cell/);
});
