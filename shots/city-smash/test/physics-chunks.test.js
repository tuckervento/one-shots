import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createPhysics, FIXED_DT, GRAVITY, SINGLES_BUDGET, SOLVER_ITERATIONS } from '../src/physics.js';
import { createStructure } from '../src/structure.js';
import { bringDown } from '../src/collapse.js';
import { mulberry32 } from '../src/city.js';

before(async () => {
  await RAPIER.init();
});

// Same construction as test/chunks.test.js: perimeter ring every layer, full slab
// where y % slabEvery === 0, roof on the top layer.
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

const allIds = (blocks) => blocks.map((b) => b.id);

test('releasing the 12x12x15 shell as chunks makes <= 1/4 as many bodies as blocks, each with exactly one collider', () => {
  const blocks = hollowShell(12, 12, 15, 3);
  const physics = createPhysics(RAPIER, blocks);
  const chunkCount = physics.releaseAsChunks(allIds(blocks));
  const { bodies, chunks } = physics.bodyCounts();
  console.log(`  shell: ${blocks.length} blocks -> ${chunkCount} chunks`);
  assert.equal(chunks, chunkCount);
  assert.equal(bodies, chunkCount);
  assert.ok(bodies * 4 <= blocks.length, `${bodies} bodies for ${blocks.length} blocks exceeds 1/4`);
  // Frozen blocks have no body and their colliders go at release, so the chunks (plus the
  // ground's collider) are all that's left in the world.
  physics.world.bodies.forEach((body) => {
    assert.equal(body.numColliders(), 1, `body ${body.handle} has ${body.numColliders()} colliders`);
  });
  assert.equal(physics.world.bodies.len(), chunkCount, 'body count != chunk count');
  assert.equal(physics.world.colliders.len(), chunkCount + 1, 'chunk colliders + the ground');
  assert.deepEqual(physics.counts(), { frozen: 0, dynamic: blocks.length, balls: 0 });
  physics.dispose();
});

test('right after release as chunks, every block pose equals its home pose', () => {
  const blocks = hollowShell(12, 12, 15, 3);
  const physics = createPhysics(RAPIER, blocks);
  physics.releaseAsChunks(allIds(blocks));
  for (const block of blocks) {
    assert.equal(physics.isFrozen(block.id), false);
    const { position, rotation } = physics.getBlockPose(block.id);
    const home = { x: block.x + 0.5, y: block.y + 0.5, z: block.z + 0.5 };
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(position[axis] - home[axis]) <= 1e-4, `block ${block.id} ${axis}: ${position[axis]} vs home ${home[axis]}`);
    }
    for (const [axis, want] of [['x', 0], ['y', 0], ['z', 0], ['w', 1]]) {
      assert.ok(Math.abs(rotation[axis] - want) <= 1e-4, `block ${block.id} rotation.${axis}=${rotation[axis]}`);
    }
  }
  physics.dispose();
});

/** A solid w x h x d cluster whose lowest layer starts at y0 (blocks hang in the air). */
function cluster(w, h, d, y0) {
  const blocks = [];
  for (let y = 0; y < h; y++)
    for (let z = 0; z < d; z++)
      for (let x = 0; x < w; x++) blocks.push({ id: blocks.length, x, y: y0 + y, z, buildingId: 0, color: 0xcccccc });
  return blocks;
}

function dropChunk(options, seconds = 4) {
  const blocks = cluster(3, 3, 3, 20); // one 27-block chunk, its bottom 20 units above the ground
  const physics = createPhysics(RAPIER, blocks, options);
  assert.equal(physics.releaseAsChunks(allIds(blocks)), 1);
  let reported = [];
  for (let i = 0; i < seconds * 60; i++) reported.push(...physics.step());
  return { blocks, physics, reported };
}

test('a chunk dropped from 20 units shatters into its blocks with a low threshold', () => {
  const { blocks, physics, reported } = dropChunk({ shatterForce: 500 });
  assert.deepEqual(physics.bodyCounts(), { bodies: 27, chunks: 0, shatteredSingles: 27 });
  assert.deepEqual(physics.counts(), { frozen: 0, dynamic: 27, balls: 0 });
  assert.deepEqual(reported, [], 'shattering is not an impact release; step() must not report it');
  for (const block of blocks) {
    const { position } = physics.getBlockPose(block.id);
    assert.ok(position.y > 0.4 && position.y < 5, `block ${block.id} y=${position.y} should have landed on the ground`);
  }
  physics.dispose();
});

test('a released chunk free-falls untouched by the frozen blocks it replaced', () => {
  const blocks = cluster(3, 3, 3, 20);
  const physics = createPhysics(RAPIER, blocks);
  physics.releaseAsChunks(allIds(blocks));
  const steps = 30;
  for (let i = 0; i < steps; i++) physics.step();
  // Control: the same box falling in an empty world, so the expected drop comes
  // from Rapier itself rather than from a model of its integrator (substeps).
  const control = new RAPIER.World(GRAVITY);
  control.timestep = FIXED_DT;
  control.numSolverIterations = SOLVER_ITERATIONS; // free fall substeps with it
  const free = control.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(1.5, 21.5, 1.5));
  control.createCollider(RAPIER.ColliderDesc.cuboid(1.48, 1.48, 1.48), free);
  for (let i = 0; i < steps; i++) control.step();
  const expectedDrop = 21.5 - free.translation().y;
  control.free();
  const { position, rotation } = physics.getBlockPose(13); // the center block sits at the chunk's center
  assert.ok(Math.abs(21.5 - position.y - expectedDrop) < 1e-4, `drop ${21.5 - position.y} vs free fall ${expectedDrop}`);
  assert.ok(Math.abs(position.x - 1.5) < 1e-3 && Math.abs(position.z - 1.5) < 1e-3, `pushed sideways to (${position.x}, ${position.z})`);
  assert.ok(Math.abs(rotation.w - 1) < 1e-6, `chunk started spinning: rotation.w=${rotation.w}`);
  physics.dispose();
});

test('the same drop leaves the chunk whole with a very high threshold', () => {
  const { blocks, physics, reported } = dropChunk({ shatterForce: 1e9 });
  assert.deepEqual(physics.bodyCounts(), { bodies: 1, chunks: 1, shatteredSingles: 0 });
  assert.deepEqual(reported, []);
  // Still rigid: block 0 and block 26 keep their original separation (2 cells on each axis).
  const a = physics.getBlockPose(0).position;
  const b = physics.getBlockPose(26).position;
  const dist = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  assert.ok(Math.abs(dist - Math.hypot(2, 2, 2)) < 1e-3, `chunk deformed: corner distance ${dist}`);
  assert.ok(physics.getBlockPose(13).position.y < 5, 'chunk should have landed');
  physics.dispose();
});

test('shattering never exceeds SINGLES_BUDGET (and chunks that would exceed it stay whole)', () => {
  assert.ok(Number.isInteger(SINGLES_BUDGET) && SINGLES_BUDGET > 0);
  // Four 27-block chunks 10 cells apart, all dropped from 20 units, with a budget that fits only one.
  const blocks = [];
  for (let i = 0; i < 4; i++) {
    for (const b of cluster(3, 3, 3, 20)) blocks.push({ ...b, id: blocks.length, x: b.x + i * 10, buildingId: i });
  }
  const budget = 50;
  const physics = createPhysics(RAPIER, blocks, { shatterForce: 500, singlesBudget: budget });
  assert.equal(physics.releaseAsChunks(allIds(blocks)), 4);
  let peak = 0;
  for (let i = 0; i < 4 * 60; i++) {
    physics.step();
    const { shatteredSingles } = physics.bodyCounts();
    peak = Math.max(peak, shatteredSingles);
    assert.ok(shatteredSingles <= budget, `step ${i}: ${shatteredSingles} singles exceed budget ${budget}`);
  }
  assert.deepEqual(physics.bodyCounts(), { bodies: 27 + 3, chunks: 3, shatteredSingles: 27 }, 'one chunk shattered, three stayed whole');
  assert.equal(peak, 27);
  physics.dispose();
});

test('a spinning chunk reports rotated, rigid block poses (chunk transform + local offset)', () => {
  const blocks = cluster(3, 3, 3, 40); // high up, so it is still in free fall after 0.5 s
  const physics = createPhysics(RAPIER, blocks);
  physics.releaseAsChunks(allIds(blocks), { angularVelocity: { x: 0, y: 0, z: 3 }, velocity: { x: 5, y: 0, z: 0 } });
  for (let i = 0; i < 30; i++) physics.step();
  const center = physics.getBlockPose(13); // the middle block sits at the chunk center
  const corner = physics.getBlockPose(0);
  assert.ok(Math.abs(center.rotation.z) > 0.1, `chunk should have rotated, got ${JSON.stringify(center.rotation)}`);
  assert.deepEqual(corner.rotation, center.rotation, 'every block of a chunk shares its rotation');
  assert.ok(Math.abs(Math.hypot(corner.position.x - center.position.x, corner.position.y - center.position.y, corner.position.z - center.position.z) - Math.hypot(1, 1, 1)) < 1e-4);
  // After a rotation about z the corner's x/y offset differs from its identity offset (-1, -1).
  const dx = corner.position.x - center.position.x;
  const dy = corner.position.y - center.position.y;
  assert.ok(Math.hypot(dx + 1, dy + 1) > 0.3, `corner offset (${dx}, ${dy}) was not rotated`);
  assert.ok(Math.abs(center.position.x - (1.5 + 5 * 0.5)) < 0.2, `chunk should have moved ~2.5 in x, center x=${center.position.x}`);
  physics.dispose();
});

test('a fast chunk tears frozen blocks loose, and step() reports them but not the chunk blocks', () => {
  // A 3x3x3 chunk (ids 0..26) high above the ground, thrown at a frozen 1-thick wall 8 cells away.
  const blocks = cluster(3, 3, 3, 10);
  for (let y = 10; y < 13; y++) for (let z = 0; z < 3; z++) blocks.push({ id: blocks.length, x: 10, y, z, buildingId: 1, color: 0 });
  const physics = createPhysics(RAPIER, blocks, { shatterForce: 1e9 });
  assert.equal(physics.releaseAsChunks(allIds(blocks.slice(0, 27)), { velocity: { x: 40, y: 0, z: 0 } }), 1);
  const reported = [];
  for (let i = 0; i < 60; i++) reported.push(...physics.step());
  const wallIds = blocks.slice(27).map((b) => b.id);
  assert.ok(reported.length >= 3, `expected the chunk to tear >= 3 wall blocks loose, got ${reported.length}`);
  for (const id of reported) assert.ok(wallIds.includes(id), `reported id ${id} is not a wall block`);
  assert.equal(new Set(reported).size, reported.length);
  physics.dispose();
});

test('releaseAsChunks with impulseFor gives each chunk the motion computed from its own center', () => {
  const blocks = hollowShell(12, 12, 15, 3);
  const physics = createPhysics(RAPIER, blocks);
  // Push each chunk away from x = 6 and spin it by its height: different per chunk.
  const impulseFor = (c) => ({ velocity: { x: c.x < 6 ? -2 : 2, y: 0, z: 0 }, angularVelocity: { x: 0, y: c.y / 10, z: 0 } });
  const chunkCount = physics.releaseAsChunks(allIds(blocks), { impulseFor });
  let checked = 0;
  physics.world.bodies.forEach((body) => {
    const center = body.translation(); // no step yet: still the chunk's release center
    const want = impulseFor(center);
    const v = body.linvel();
    const w = body.angvel();
    assert.deepEqual([v.x, v.y, v.z], [want.velocity.x, want.velocity.y, want.velocity.z], `chunk at ${JSON.stringify(center)} velocity`);
    assert.ok(Math.abs(w.y - want.angularVelocity.y) < 1e-6, `chunk at ${JSON.stringify(center)} angvel.y=${w.y}`);
    checked++;
  });
  assert.equal(checked, chunkCount);
  assert.throws(() => physics.releaseAsChunks([], { impulseFor, velocity: { x: 0, y: 0, z: 0 } }), /not both/);
  assert.throws(() => physics.releaseAsChunks([], { impulseFor: 5 }), /impulseFor must be a function/);
  physics.dispose();
});

// --- cleanup of retired bodies (3.2) -------------------------------------------

test('released frozen blocks leave nothing behind to clean up', () => {
  const blocks = hollowShell(12, 12, 15, 3);
  const physics = createPhysics(RAPIER, blocks);
  assert.equal(physics.world.bodies.len(), 0, 'frozen blocks have no bodies');
  const chunkCount = physics.releaseAsChunks(allIds(blocks));
  assert.equal(physics.retiredCount(), 0);
  assert.equal(physics.world.bodies.len(), chunkCount, 'only the chunk bodies exist');
  for (let i = 0; i < 60; i++) physics.step();
  assert.deepEqual(physics.counts(), { frozen: 0, dynamic: blocks.length, balls: 0 });
  physics.dispose();
});

test('collectGarbage stops once its time budget is spent, and the next call carries on', () => {
  // 27 balls that all expire on the first step: despawned balls are queued, not removed.
  const physics = createPhysics(RAPIER, cluster(1, 1, 1, 0), { ballTimeoutSteps: 1 });
  for (let i = 0; i < 27; i++) physics.fireBall({ position: { x: 10, y: 5, z: i * 2 }, velocity: { x: 0, y: 0, z: 0 }, radius: 0.5 });
  physics.step();
  assert.equal(physics.retiredCount(), 27, 'precondition: 27 bodies queued');
  let now = 0;
  const clock = () => now++; // every read advances 1 ms
  const first = physics.collectGarbage({ budgetMs: 5, clock });
  assert.ok(first.removed >= 1 && first.removed <= 5, `removed ${first.removed} with a 5 ms budget at 1 ms per read`);
  assert.equal(first.remaining, 27 - first.removed);
  const second = physics.collectGarbage({ budgetMs: 5, clock });
  assert.equal(second.remaining, 27 - first.removed - second.removed);
  assert.ok(second.removed >= 1, 'the next call should carry on');
  assert.deepEqual(physics.collectGarbage({ budgetMs: 0 }), { removed: 0, remaining: physics.retiredCount() });
  assert.throws(() => physics.collectGarbage({}), /budgetMs must be a number/);
  assert.throws(() => physics.collectGarbage({ budgetMs: -1 }), /budgetMs must be a number/);
  physics.dispose();
});

test('a shattered chunk body is queued for collection instead of removed mid-step', () => {
  const { physics } = dropChunk({ shatterForce: 500 });
  assert.equal(physics.bodyCounts().shatteredSingles, 27, 'precondition: the chunk shattered');
  assert.equal(physics.retiredCount(), 1, 'the chunk body');
  physics.collectGarbage({ budgetMs: Infinity });
  assert.equal(physics.world.bodies.len(), 27, 'only the 27 single-block bodies should be left');
  physics.dispose();
});

test('quietSteps counts steps with no release and nothing fast, and resets on either', () => {
  const blocks = cluster(3, 3, 3, 0);
  const physics = createPhysics(RAPIER, blocks);
  for (let i = 0; i < 5; i++) physics.step();
  assert.equal(physics.quietSteps(), 5);
  physics.release([0]);
  assert.equal(physics.quietSteps(), 0, 'release() resets it');
  physics.step(); // block 0 stays put, slow
  assert.equal(physics.quietSteps(), 1);
  physics.releaseAsChunks([4]);
  assert.equal(physics.quietSteps(), 0, 'releaseAsChunks() resets it');
  physics.step();
  physics.fireBall({ position: { x: 50, y: 10, z: 50 }, velocity: { x: 20, y: 0, z: 0 }, radius: 0.5 });
  assert.equal(physics.quietSteps(), 0, 'firing resets it');
  for (let i = 0; i < 5; i++) physics.step();
  assert.equal(physics.quietSteps(), 0, 'a ball at 20 u/s keeps it at 0');
  physics.dispose();
});

test('rubble does not go on shattering under its own weight once a collapse has settled', () => {
  // Most of a 40-tall building (the city's tallest) comes down: the heaviest pile a collapse makes.
  const blocks = hollowShell(13, 13, 40, 3);
  const physics = createPhysics(RAPIER, blocks);
  const structure = createStructure(blocks);
  const rand = mulberry32(1);
  const base = blocks.filter((b) => b.x <= 10 && b.y <= 3).map((b) => b.id);
  physics.release(base, { velocity: { x: -12, y: 2, z: 0 } });
  bringDown(structure.release(base), { physics, blocks, rand });
  const run = (seconds) => {
    for (let i = 0; i < seconds * 60; i++) bringDown(structure.release(physics.step()), { physics, blocks, rand });
  };
  run(10);
  const landed = physics.bodyCounts().shatteredSingles;
  assert.ok(landed > 0, 'precondition: some of it broke on landing');
  run(5);
  assert.equal(physics.bodyCounts().shatteredSingles, landed);
  physics.dispose();
});
