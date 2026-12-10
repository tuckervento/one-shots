// Long-session lifecycle (PLAN 3.5): ball despawn, ball cap, removed debris.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { createPhysics, BALL_FLOOR_Y } from '../src/physics.js';

before(async () => {
  await RAPIER.init();
});

// A lone far block gives the world a bounding box: x in [40, 41], z in [0, 1].
const oneBlock = () => [{ id: 0, x: 40, y: 0, z: 0, buildingId: 0, color: 0xffffff }];
const still = { x: 0, y: 0, z: 0 };
const run = (physics, steps) => { for (let i = 0; i < steps; i++) physics.step(); };

test('a ball is removed after ballTimeoutSteps, through the graveyard', () => {
  const removed = [];
  const physics = createPhysics(RAPIER, oneBlock(), { ballTimeoutSteps: 30, onBallRemoved: (b) => removed.push(b) });
  const ball = physics.fireBall({ position: { x: 0, y: 1, z: 0 }, velocity: still, radius: 1 });
  run(physics, 29);
  assert.equal(physics.counts().balls, 1, 'alive one step before the timeout');
  assert.equal(removed.length, 0);
  physics.step();
  assert.equal(physics.counts().balls, 0);
  assert.deepEqual(removed, [ball]);
  assert.equal(physics.isBallLive(ball), false);
  assert.equal(physics.retiredCount(), 1, 'queued for collectGarbage, not removed');
  assert.equal(ball.isEnabled(), false);
  physics.dispose();
});

test('a ball that leaves the bounding box plus margin is removed; one inside stays', () => {
  // Box x in [40, 41], z in [0, 1], margin 5: x in [35, 46] and z in [-5, 6] are in. Start high so neither lands within the run (the two start apart so they don't collide).
  const physics = createPhysics(RAPIER, oneBlock(), { boundsMargin: 5 });
  const out = physics.fireBall({ position: { x: 38, y: 50, z: 0 }, velocity: { x: 0, y: 0, z: 10 }, radius: 0.5 });
  const inside = physics.fireBall({ position: { x: 44, y: 50, z: 0 }, velocity: { x: 0, y: 0, z: 2 }, radius: 0.5 });
  run(physics, 60); // out: z = 10 at t = 1 s; inside: z = 2
  assert.equal(physics.isBallLive(out), false);
  assert.equal(physics.isBallLive(inside), true);
  assert.equal(physics.counts().balls, 1);
  physics.dispose();
});

test('a ball that falls below BALL_FLOOR_Y is removed', () => {
  // Over the box margin but past the ground's edge there's nothing to land on: start beyond the 1000 ground.
  const physics = createPhysics(RAPIER, oneBlock(), { boundsMargin: 5000 });
  const ball = physics.fireBall({ position: { x: 1500, y: 5, z: 0 }, velocity: still, radius: 1 });
  run(physics, 120); // free fall: -10 after ~1.5 s
  assert.ok(ball.translation().y < BALL_FLOOR_Y + 1);
  assert.equal(physics.isBallLive(ball), false);
  physics.dispose();
});

test('firing past maxBalls removes the oldest ball first', () => {
  const removed = [];
  const physics = createPhysics(RAPIER, oneBlock(), { maxBalls: 3, onBallRemoved: (b) => removed.push(b) });
  const fired = [];
  for (let i = 0; i < 5; i++) {
    fired.push(physics.fireBall({ position: { x: 36 + i * 2, y: 20, z: 0 }, velocity: still, radius: 0.5 }));
    assert.ok(physics.counts().balls <= 3);
  }
  assert.equal(physics.counts().balls, 3);
  assert.deepEqual(removed, [fired[0], fired[1]], 'oldest first');
  assert.deepEqual(fired.map((b) => physics.isBallLive(b)), [false, false, true, true, true]);
  assert.equal(physics.retiredCount(), 2);
  physics.dispose();
});

test('onBallRemoved sees the ball still enabled and readable, then it is disabled', () => {
  let seen = null;
  const physics = createPhysics(RAPIER, oneBlock(), {
    ballTimeoutSteps: 5,
    onBallRemoved: (body) => {
      seen = { enabled: body.isEnabled(), y: body.translation().y, live: physics.isBallLive(body) };
    },
  });
  const ball = physics.fireBall({ position: { x: 40, y: 20, z: 0 }, velocity: still, radius: 0.5 });
  run(physics, 5);
  assert.equal(seen.enabled, true, 'enabled when the callback runs');
  assert.ok(seen.y < 20 && seen.y > 19, `readable position, got ${seen.y}`);
  assert.equal(ball.isEnabled(), false, 'disabled afterwards');
  physics.dispose();
});

// Blocks past the 1000-unit ground edge have nothing under them: released, they fall forever.
const offGround = () => [
  { id: 0, x: 1500, y: 5, z: 0, buildingId: 0, color: 0xffffff },
  { id: 1, x: 1502, y: 5, z: 0, buildingId: 0, color: 0xffffff },
  { id: 2, x: 1503, y: 5, z: 0, buildingId: 0, color: 0xffffff },
  { id: 3, x: 1510, y: 5, z: 0, buildingId: 0, color: 0xffffff }, // stays frozen
];

test('debris that falls out of the world is removed, stays released, and keeps its last pose', () => {
  const physics = createPhysics(RAPIER, offGround());
  physics.release([0]);
  physics.releaseAsChunks([1, 2]); // one 2-block chunk
  assert.equal(physics.isRemoved(0), false);
  assert.equal(physics.isRemoved(1), false);
  run(physics, 240); // 4 s of free fall: far below DEBRIS_FLOOR_Y
  for (const id of [0, 1, 2]) {
    assert.equal(physics.isRemoved(id), true, `block ${id} removed`);
    assert.equal(physics.isFrozen(id), false, `block ${id} still counts as released`);
  }
  assert.equal(physics.isRemoved(3), false, 'frozen blocks are never removed');
  assert.equal(physics.counts().dynamic, 3, 'removed debris stays in the released count');
  assert.deepEqual(physics.bodyCounts(), { bodies: 0, chunks: 0, shatteredSingles: 0 });

  // The pose is its last one at removal: below the floor, still the same after more steps and after GC frees the bodies.
  const single = physics.getBlockPose(0);
  const chunked = physics.getBlockPose(1);
  assert.ok(single.position.y < -20 && single.position.y > -40, `single y ${single.position.y}`);
  assert.ok(chunked.position.y < -20 && chunked.position.y > -40, `chunk block y ${chunked.position.y}`);
  assert.ok(Math.abs(physics.getBlockPose(2).position.x - chunked.position.x - 1) < 1e-6, 'chunk blocks keep their offset');
  run(physics, 60);
  physics.collectGarbage({ budgetMs: Infinity });
  assert.deepEqual(physics.getBlockPose(0), single);
  assert.deepEqual(physics.getBlockPose(1), chunked);
  assert.deepEqual(physics.releasedIds(), [0, 1, 2]);
  physics.dispose();
});

test('quietSteps recovers after a ball falls off the world (3.3 left it at 0 forever)', () => {
  const physics = createPhysics(RAPIER, offGround());
  const ball = physics.fireBall({ position: { x: 1500, y: 5, z: 20 }, velocity: still, radius: 1 });
  run(physics, 60);
  assert.equal(physics.quietSteps(), 0, 'the ball is falling fast and still live');
  assert.equal(physics.isBallLive(ball), true);
  run(physics, 120); // falls past BALL_FLOOR_Y and is removed
  assert.equal(physics.isBallLive(ball), false);
  const quiet = physics.quietSteps();
  assert.ok(quiet > 0, `quietSteps ${quiet} after the ball is gone`);
  run(physics, 60);
  assert.equal(physics.quietSteps(), quiet + 60);
  physics.dispose();
});
