import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createPhysics, BALL_DENSITY } from '../src/physics.js';

before(async () => {
  await RAPIER.init();
});

/** Solid box of blocks with min corner (x0, y0, z0); ids are array indices. */
function makeBox(x0, y0, z0, w, h, d) {
  const blocks = [];
  for (let y = y0; y < y0 + h; y++)
    for (let z = z0; z < z0 + d; z++)
      for (let x = x0; x < x0 + w; x++) blocks.push({ id: blocks.length, x, y, z, buildingId: 0, color: 0xcccccc });
  return blocks;
}

// 7 wide (z) x 7 high (y) x 1 thick (x) wall on the ground; its center is (30.5, 3.5, 0.5).
const wall = () => makeBox(30, 0, -3, 1, 7, 7);
const WALL_X_FAR = 31; // x of the wall's far face
const fireAtWall = (physics, { speed, radius, x = 10 }) =>
  physics.fireBall({ position: { x, y: 3.5, z: 0.5 }, velocity: { x: speed, y: 0, z: 0 }, radius });

function simulate(physics, seconds, perStep = () => {}) {
  for (let i = 0; i < Math.round(seconds * 60); i++) perStep(physics.step());
}

test('frozen blocks report their exact home center and identity rotation', () => {
  const blocks = [
    { id: 0, x: 0, y: 0, z: 0, buildingId: 0, color: 0 },
    { id: 1, x: -3, y: 4, z: 7, buildingId: 0, color: 0 },
  ];
  const physics = createPhysics(RAPIER, blocks);
  physics.fireBall({ position: { x: 20, y: 5, z: 5 }, velocity: { x: 0, y: 0, z: 0 }, radius: 1 });
  simulate(physics, 1); // a ball resting elsewhere must not disturb frozen blocks
  assert.deepEqual(physics.getBlockPose(0), { position: { x: 0.5, y: 0.5, z: 0.5 }, rotation: { x: 0, y: 0, z: 0, w: 1 } });
  assert.deepEqual(physics.getBlockPose(1), { position: { x: -2.5, y: 4.5, z: 7.5 }, rotation: { x: 0, y: 0, z: 0, w: 1 } });
  assert.deepEqual(physics.counts(), { frozen: 2, dynamic: 0, balls: 1 });
  physics.dispose();
});

test('a radius-1 ball at 40 u/s tears through the center of a 7x7x1 wall and leaves the corners frozen', () => {
  const physics = createPhysics(RAPIER, wall());
  const ball = fireAtWall(physics, { speed: 40, radius: 1 });
  const released = [];
  simulate(physics, 3, (ids) => released.push(...ids));
  console.log(`  [a] released ${released.length} blocks, ball ended at x=${ball.translation().x.toFixed(2)}`);
  assert.ok(ball.translation().x > WALL_X_FAR + 1, `ball center x=${ball.translation().x} is not past the wall (far face x=${WALL_X_FAR})`);
  assert.ok(released.length >= 3, `expected >= 3 released blocks, got ${released.length}`);
  for (const corner of [0, 6, 42, 48]) assert.ok(physics.isFrozen(corner), `corner block ${corner} should still be frozen`);
  physics.dispose();
});

test('the same ball at 3 u/s releases nothing and does not get past the wall', () => {
  const physics = createPhysics(RAPIER, wall());
  const ball = fireAtWall(physics, { speed: 3, radius: 1, x: 27 }); // starts close so it really reaches the wall
  const released = [];
  let maxX = -Infinity;
  simulate(physics, 3, (ids) => {
    released.push(...ids);
    maxX = Math.max(maxX, ball.translation().x);
  });
  assert.equal(released.length, 0);
  assert.equal(physics.counts().dynamic, 0);
  assert.ok(maxX > 28.9, `ball only reached x=${maxX}; it should touch the wall face (x=30) at center x=29`);
  assert.ok(maxX < 30, `ball center reached x=${maxX} and should still be in front of the wall (x=30)`);
  physics.dispose();
});

test('a radius-2 ball releases more blocks than a radius-0.75 ball at the same speed', () => {
  const releasedBy = (radius) => {
    const physics = createPhysics(RAPIER, wall());
    fireAtWall(physics, { speed: 40, radius });
    const released = [];
    simulate(physics, 3, (ids) => released.push(...ids));
    physics.dispose();
    return released.length;
  };
  const small = releasedBy(0.75);
  const big = releasedBy(2);
  console.log(`  [c] r=0.75 released ${small}, r=2 released ${big}`);
  assert.ok(big > small, `radius 2 released ${big}, radius 0.75 released ${small}`);
});

test('a loose block bounces off a standing one at 40 u/s, and tears it loose at 100', () => {
  // Two blocks high above the ground, 8 cells apart on x: id 0 is thrown at id 1.
  const throwAt = (speed) => {
    const blocks = [
      { id: 0, x: 0, y: 10, z: 0, buildingId: 0, color: 0 },
      { id: 1, x: 8, y: 10, z: 0, buildingId: 0, color: 0 },
    ];
    const physics = createPhysics(RAPIER, blocks);
    assert.deepEqual(physics.release([0], { velocity: { x: speed, y: 0, z: 0 } }), [0]);
    const reported = [];
    simulate(physics, 1, (ids) => reported.push(...ids));
    const thrownX = physics.getBlockPose(0).position.x;
    physics.dispose();
    return { reported, thrownX };
  };
  const slow = throwAt(40);
  assert.deepEqual(slow.reported, [], 'debris is weaker than a ball');
  assert.ok(slow.thrownX < 8, `it should have been stopped, but got to x=${slow.thrownX}`);
  assert.deepEqual(throwAt(100).reported, [1], 'step() reports the impact release of block 1, and not the explicit release of block 0');
});

test('a block id is never reported released twice, and explicit releases are never reported', () => {
  const physics = createPhysics(RAPIER, wall());
  const explicit = physics.release([24]); // the wall's center block, ON the ball's path, released by hand
  assert.deepEqual(explicit, [24]);
  assert.deepEqual(physics.release([24]), [], 'releasing an already-released id is a no-op');
  fireAtWall(physics, { speed: 40, radius: 2 });
  fireAtWall(physics, { speed: 40, radius: 1 }); // a second ball into the debris field
  const reported = [];
  simulate(physics, 4, (ids) => reported.push(...ids));
  assert.ok(reported.length > 10, `expected a real tear-through, got only ${reported.length} reports`);
  assert.equal(new Set(reported).size, reported.length, 'an id was reported more than once');
  assert.ok(!reported.includes(24), 'explicitly released block 24 must not be reported by step()');
  assert.equal(physics.counts().dynamic, reported.length + 1, 'dynamic count = impact releases + the explicit one');
  physics.dispose();
});

test('isFrozen and getBlockPose throw on an unknown id', () => {
  const physics = createPhysics(RAPIER, makeBox(0, 0, 0, 2, 1, 1));
  assert.equal(physics.isFrozen(1), true);
  for (const bad of [-1, 2, 0.5, NaN, undefined, '0']) {
    assert.throws(() => physics.isFrozen(bad), /isFrozen/, `isFrozen(${String(bad)})`);
    assert.throws(() => physics.getBlockPose(bad), /getBlockPose/, `getBlockPose(${String(bad)})`);
  }
  physics.dispose();
});

test('fireBall density sets the ball mass (default BALL_DENSITY), and a bad density throws', () => {
  const physics = createPhysics(RAPIER, []);
  const still = { x: 0, y: 0, z: 0 };
  const normal = physics.fireBall({ position: { x: 0, y: 5, z: 0 }, velocity: still, radius: 1 });
  const heavy = physics.fireBall({ position: { x: 10, y: 5, z: 0 }, velocity: still, radius: 1, density: 16 });
  physics.step(); // mass properties are settled by a step
  const unitBall = (4 / 3) * Math.PI;
  assert.ok(Math.abs(normal.mass() - unitBall * BALL_DENSITY) < 1e-3, `default mass ${normal.mass()}`);
  assert.ok(Math.abs(heavy.mass() - unitBall * 16) < 1e-3, `density-16 mass ${heavy.mass()}`);
  assert.throws(() => physics.fireBall({ position: still, velocity: still, radius: 1, density: 0 }), /density must be a positive number/);
  physics.dispose();
});

/** Hollow building like the city's: perimeter walls, a floor slab every 3 layers and a roof. */
function hollowBuilding(x0, z0, w, d, h) {
  const blocks = [];
  for (let y = 0; y < h; y++) {
    const slab = y % 3 === 0 || y === h - 1;
    for (let z = z0; z < z0 + d; z++)
      for (let x = x0; x < x0 + w; x++) {
        const onWall = x === x0 || x === x0 + w - 1 || z === z0 || z === z0 + d - 1;
        if (onWall || slab) blocks.push({ id: blocks.length, x, y, z, buildingId: 0, color: 0xcccccc });
      }
  }
  return blocks;
}

test('a radius-1 ball at 40 u/s goes all the way through a hollow building (Q, 3.3)', () => {
  // Seed-42 building 14's footprint: x 31..37, 11 deep, 10 high. The ball comes in like the
  // launcher's default shot: low, slightly descending, between the ground slab and the next.
  const blocks = hollowBuilding(31, -5, 7, 11, 10);
  const physics = createPhysics(RAPIER, blocks);
  const ball = physics.fireBall({ position: { x: 24, y: 3, z: 0.5 }, velocity: { x: 40, y: -2.5, z: 0 }, radius: 1 });
  let maxX = -Infinity;
  simulate(physics, 3, () => { maxX = Math.max(maxX, ball.translation().x); });
  assert.ok(maxX > 38 + 1, `ball reached x=${maxX.toFixed(2)}; the back wall's far face is x=38`);
  physics.dispose();
});

// Debris settles on standing blocks and falls asleep there. When the block under it goes,
// it has to wake up and fall rather than hang in the air.
for (const [path, letGo] of [
  ['release', (physics) => physics.release([0])],
  ['releaseAsChunks', (physics) => physics.releaseAsChunks([0])],
]) {
  test(`debris asleep on a standing block wakes and falls when ${path} lets that block go`, () => {
    const blocks = [
      { id: 0, x: 0, y: 8, z: 0, buildingId: 0, color: 0 }, // the standing block, in mid-air
      { id: 1, x: 0, y: 9, z: 0, buildingId: 0, color: 0 }, // dropped onto it
    ];
    const physics = createPhysics(RAPIER, blocks);
    physics.release([1]);
    simulate(physics, 5);
    let awake = 0;
    physics.world.forEachActiveRigidBody((body) => { if (body.isEnabled()) awake++; });
    assert.equal(awake, 0, 'precondition: the debris is asleep');
    assert.ok(physics.getBlockPose(1).position.y > 9, 'precondition: the debris rests on the standing block');
    letGo(physics);
    simulate(physics, 2);
    assert.ok(physics.getBlockPose(1).position.y < 3, `debris is still hanging at y=${physics.getBlockPose(1).position.y}`);
    physics.dispose();
  });
}

test('firstHit finds where a ball on a path first touches a wall, ignores other balls, and is null on a clear path', () => {
  const physics = createPhysics(RAPIER, wall()); // near face x = 30, y 0..7, z -3..4
  physics.fireBall({ position: { x: 20, y: 3.5, z: 0.5 }, velocity: { x: 0, y: 0, z: 0 }, radius: 1 }); // in the way
  physics.step(); // queries see the world as of the last step
  const path = [];
  for (let x = 10; x <= 40; x += 1.5) path.push({ x, y: 3.5, z: 0.5 });
  const hit = physics.firstHit(path, 1);
  assert.ok(Math.abs(hit.position.x - 29) < 0.05, `touches at center x=${hit.position.x}, expected about 29`);
  assert.ok(path[hit.index - 1].x <= hit.position.x && hit.position.x <= path[hit.index].x, `segment ${hit.index}`);
  assert.equal(physics.firstHit(path.map((p) => ({ ...p, z: 30 })), 1), null, 'a path past the wall');
  assert.throws(() => physics.firstHit(path, 0), /radius must be a positive number/);
  physics.dispose();
});
