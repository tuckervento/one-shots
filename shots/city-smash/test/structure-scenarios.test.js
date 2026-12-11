// What should happen to a building after recognizable kinds of damage (the 2026-12-11 polish
// design). A regular building is 13x13x20 and a tower 5x5x24, hollow like the city's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStructure } from '../src/structure.js';

function hollow(w, d, h) {
  const blocks = [];
  for (let y = 0; y < h; y++) {
    const slab = y % 3 === 0 || y === h - 1;
    for (let x = 0; x < w; x++)
      for (let z = 0; z < d; z++) {
        const wall = x === 0 || z === 0 || x === w - 1 || z === d - 1;
        if (slab || wall) blocks.push({ id: blocks.length, x, y, z, buildingId: 0, color: 0 });
      }
  }
  return blocks;
}

// Knocks out every block `hit` matches; `standing(pred)` counts the blocks still up.
function damage(blocks, hit) {
  const structure = createStructure(blocks);
  const removed = blocks.filter(hit).map((b) => b.id);
  const { dropped, toppled } = structure.release(removed);
  const fell = dropped.length + toppled.reduce((n, t) => n + t.ids.length, 0);
  const total = (pred) => blocks.filter(pred).length;
  const standing = (pred) => blocks.filter((b) => structure.isFrozen(b.id) && pred(b)).length;
  return { structure, removed, dropped, toppled, fell, total, standing };
}

const BUILDING = [13, 13, 20];

test('a 9-wide gap through a 13-wide building clears the walls above it and leaves both sides standing', () => {
  const r = damage(hollow(...BUILDING), (b) => b.x >= 2 && b.x <= 10 && b.y <= 3);
  // Floors may still span the gap: the side walls that carry them are standing.
  const wallOverGap = (b) => b.x >= 5 && b.x <= 7 && (b.z === 0 || b.z === 12) && b.y > 3;
  const sides = (b) => b.x <= 1 || b.x >= 11;
  assert.deepEqual(r.toppled, [], 'nothing topples');
  assert.equal(r.standing(wallOverGap), 0, 'no wall should hang over the gap');
  assert.equal(r.standing(sides), r.total(sides), 'both sides should stand');
});

test('a small high hole drops at most 30 blocks', () => {
  const r = damage(hollow(...BUILDING), (b) => b.z === 0 && Math.hypot(b.x - 6, b.y - 8) <= 2.2);
  console.log(`  fell ${r.fell}`);
  assert.ok(r.removed.length > 10, 'precondition: a real hole');
  assert.ok(r.fell <= 30, `${r.fell} fell`);
});

test('a one-ball tunnel at street level drops at most 30 blocks', () => {
  const r = damage(hollow(...BUILDING), (b) => Math.hypot(b.x - 6, b.y - 2) <= 1.8);
  console.log(`  fell ${r.fell}`);
  assert.ok(r.removed.length > 30, 'precondition: a real tunnel');
  assert.ok(r.fell <= 30, `${r.fell} fell`);
});

test('losing half of the base brings down that half and leaves the other standing', () => {
  const r = damage(hollow(...BUILDING), (b) => b.x <= 7 && b.y <= 3);
  const lost = (b) => b.x <= 3 && b.y > 3;
  const kept = (b) => b.x >= 8;
  console.log(`  fell ${r.fell}; good side ${r.standing(kept)}/${r.total(kept)}`);
  assert.equal(r.standing(lost), 0, 'the undermined half should fall');
  assert.ok(r.standing(kept) >= 0.9 * r.total(kept), `only ${r.standing(kept)} of ${r.total(kept)} stand on the good side`);
});

test('a narrow tower that loses most of its base comes down to a stump', () => {
  const r = damage(hollow(5, 5, 24), (b) => b.x <= 3 && b.y <= 3);
  console.log(`  fell ${r.fell}, toppled ${JSON.stringify(r.toppled.map((t) => t.ids.length))}`);
  assert.equal(r.standing((b) => b.y > 6), 0, 'nothing above the stump should stand');
});

test('an undamaged building stays up, and so does one that only loses a single block', () => {
  const blocks = hollow(...BUILDING);
  assert.equal(damage(blocks, () => false).fell, 0);
  assert.equal(damage(blocks, (b) => b.x === 0 && b.y === 4 && b.z === 2).fell, 0);
});
