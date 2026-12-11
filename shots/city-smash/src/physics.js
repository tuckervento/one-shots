// Physics core (PLAN 1.2). No three.js, no DOM: runs under `node --test`.
//
// Intact blocks are unit cuboid colliders with NO rigid body: Rapier treats those as fixed, and
// a step costs a fraction of what one fixed body per block does. A
// block gets a DYNAMIC body ("released") when a fast dynamic body (a ball, or an
// already-released block) is about to hit it with enough momentum: before each
// world step, every fast mover queries the frozen colliders it will touch this
// step and those are released, so the solver transfers momentum and
// the mover slows naturally while tearing through.
//
// API (consumed by tasks 1.3, 3.1, 3.2, 3.3):
//   GRAVITY                        { x: 0, y: -9.81, z: 0 } (3.3's arc preview uses it)
//   FIXED_DT                       1/60, the step length of step()
//   BLOCK_STRENGTH, DEBRIS_STRENGTH, BALL_DENSITY, MIN_IMPACT_SPEED, QUERY_MARGIN   tunables
//   createPhysics(RAPIER, blocks) -> physics
//     blocks: Block[] { id, x, y, z, buildingId, color }, integer cells, id === index.
//   physics.world                  the RAPIER.World (for debugging/benchmarks)
//   physics.fireBall({ position:{x,y,z}, velocity:{x,y,z}, radius, density = BALL_DENSITY }) -> RigidBody
//                                  density (3.3) is the player's Weight control; no CCD (see fireBall)
//   physics.step() -> number[]     ids released by IMPACTS during this step, each id
//                                  reported once ever. Ids released through release()
//                                  are never reported by step().
//   physics.release(ids, { velocity?, angularVelocity? }?) -> number[]
//                                  explicit frozen -> dynamic. Already-released ids are
//                                  skipped (idempotent). Returns the ids actually
//                                  released. velocity / angularVelocity ({x,y,z}) are
//                                  applied to each of them.
//   physics.getBlockPose(id) -> { position:{x,y,z}, rotation:{x,y,z,w} }
//                                  frozen blocks: exact home center, identity rotation.
//   physics.isFrozen(id) -> boolean   throws on an unknown id
//   physics.counts() -> { frozen, dynamic, balls }   counts BLOCKS (a chunk's blocks are all dynamic).
//                                  (An existing test deepEquals this shape, so the new fields live in bodyCounts().)
//   physics.bodyCounts() -> { bodies, chunks, shatteredSingles }
//                                  bodies = dynamic rigid bodies carrying blocks (single-block
//                                  bodies + live chunks, balls excluded): the number the solver pays for.
//                                  chunks = live chunk bodies. shatteredSingles = single-block
//                                  bodies created by shattering (these count against singlesBudget).
//   physics.firstHit(path, radius) -> { index, position } | null
//                                  where a ball following path (points {x,y,z}) first touches a block,
//                                  debris or the ground, ignoring other balls: `position` is its center
//                                  there, between path[index - 1] and path[index]. Sees the world as of
//                                  the last step.
//   physics.dispose()              world.free()
//
// Chunked debris (PLAN 3.1), additive to the API above:
//   createPhysics(RAPIER, blocks, { shatterForce = SHATTER_FORCE, singlesBudget = SINGLES_BUDGET }?)
//   SHATTER_FORCE, SINGLES_BUDGET  tunables (3.2 tunes them)
//   physics.releaseAsChunks(ids, { velocity?, angularVelocity? } | { impulseFor? }?) -> number
//                                  impulseFor(chunkCenter {x,y,z}) -> { velocity, angularVelocity }
//                                  sets each chunk's motion individually (3.2's collapse impulse);
//                                  it can't be combined with velocity/angularVelocity.
//                                  Releases the still-frozen ids as rigid chunks: ids are
//                                  partitioned with partitionIntoChunks (default MAX_CHUNK) and
//                                  each chunk becomes ONE dynamic body with ONE box collider.
//                                  Already-released ids are skipped, like release(). Returns the
//                                  number of chunks created. Chunk blocks count as released:
//                                  isFrozen false, in counts().dynamic, never reported by step().
//                                  getBlockPose composes the chunk's transform with each block's
//                                  local offset. Chunks and shattered singles are tear-through movers.
//   Shatter: a chunk whose contact force in a step exceeds shatterForce is replaced by one
//   single-block body per block (world pose from the chunk, velocity v + w x r, same angular
//   velocity). Skipped (chunk stays whole) if it would push shatteredSingles above singlesBudget.
//   Shatter is evaluated inside step(); its results are not reported by step().
//
// Retired-body cleanup (3.2), additive. Despawned balls and debris, and chunk bodies replaced by
// shatter, are DISABLED and queued, not removed: removeRigidBody cost ~120 us per call in the
// 13k-body city, while a disabled body costs only ~0.2 us per step. (Frozen blocks have no body:
// their collider is removed at once, which takes a few us.)
//   physics.collectGarbage({ budgetMs, clock? }) -> { removed, remaining }
//                                  removes queued bodies until budgetMs has elapsed on clock
//                                  (default performance.now) or the queue is empty.
//   physics.retiredCount() -> number   bodies queued for removal
//   physics.quietSteps() -> number     consecutive steps with no block released (any path), no
//                                  shatter, and no mover at or above MIN_IMPACT_SPEED. fireBall,
//                                  release and releaseAsChunks reset it to 0.
//
// Long-session lifecycle (3.5), additive:
//   createPhysics(RAPIER, blocks, { ..., maxBalls = MAX_BALLS, ballTimeoutSteps = BALL_TIMEOUT_STEPS,
//                                   boundsMargin = BOUNDS_MARGIN, onBallRemoved }?)
//   Balls are removed (disabled and queued for collectGarbage, never removeRigidBody) when
//   they are older than ballTimeoutSteps, when their center leaves the blocks' bounding box
//   (x/z) grown by boundsMargin, or when they fall below BALL_FLOOR_Y. Firing past maxBalls
//   removes the oldest first. onBallRemoved(body) runs BEFORE the body is disabled, while it
//   can still be read. Debris (single blocks and chunks) that falls below DEBRIS_FLOOR_Y is
//   removed the same way, checked every DEBRIS_CHECK_STEPS steps.
//   physics.isRemoved(id) -> boolean   debris removed from the world. The block still counts as
//                                  released (isFrozen false, in counts().dynamic).
//   physics.getBlockPose(id)       for a removed id, its last pose at removal (never reads the body).
//   physics.releasedIds() -> number[]  every released id, in release order. A live array: don't mutate it.
//   physics.isBallLive(body) -> boolean   false once fireBall's body has been removed.
//   bodyCounts().shatteredSingles  counts LIVE shattered singles: removing one frees its budget.

import { partitionIntoChunks } from './chunks.js';

export const GRAVITY = Object.freeze({ x: 0, y: -9.81, z: 0 });
export const FIXED_DT = 1 / 60;

// Minimum momentum (mass x speed, block mass = 1) a ball needs to tear a block loose.
export const BLOCK_STRENGTH = 25;
// Debris needs more. At 25 it did 9/10 of all the tearing in dense cities: falling pieces chewed up
// the walls that should stay standing, and big shots cost about 75% more. Heavy slabs still smash things.
export const DEBRIS_STRENGTH = 75;
// Ball density relative to blocks (density 1): mass grows with r^3, so big balls hit harder.
export const BALL_DENSITY = 8;
// Movers slower than this (u/s) are skipped entirely, so cost scales with fast movers only.
export const MIN_IMPACT_SPEED = 8;
// The query shape is this much bigger than the mover so near misses at the step's end still release.
export const QUERY_MARGIN = 0.15;

// A chunk shatters when one contact's total force (Rapier force units, ~ mass x speed / dt for a
// hard stop) exceeds this. A resting stack of ~13 full 27-block chunks weighs ~3,400, so this must
// sit well above that. First-pass value; 3.2 tunes it.
export const SHATTER_FORCE = 10000;
// Max live single-block bodies created by shattering. Above this, chunks stay whole. First-pass; 3.2 tunes it.
export const SINGLES_BUDGET = 1500;

// Ball lifecycle (3.5). Timeout is counted in steps: 20 s.
export const BALL_TIMEOUT_STEPS = 20 * 60;
export const MAX_BALLS = 30;
// A ball is out of bounds this far (u) beyond the blocks' bounding box in x/z. The launcher
// sits ~30 u in front of the nearest block, so this keeps it and its arc inside.
export const BOUNDS_MARGIN = 60;
// Below this y a ball has left the world (the ground's top is y = 0).
export const BALL_FLOOR_Y = -10;
// Released debris below this y is removed; checked every DEBRIS_CHECK_STEPS steps (O(released)).
export const DEBRIS_FLOOR_Y = -20;
export const DEBRIS_CHECK_STEPS = 30;

// Two ways to make a big debris pile cheaper were built in 3.5 and dropped, so don't retry them lightly:
// - sleep() on slow debris: the sleeping pieces sink through the ground (5,500+ in one autofire=60 run);
// - switching calm debris to Fixed and back when hit: some pieces fly off at 100 to 4,800 u/s (cause unknown).
// Rapier's default is 4 solver iterations; 2 is measurably cheaper with debris piles (3.5).
export const SOLVER_ITERATIONS = 2;
// Balls get angular damping as rolling resistance (Rapier has none): a rolling ball stops in seconds.
export const BALL_ANGULAR_DAMPING = 3;

// Colliders are a hair smaller than the 1-unit cells they sit in (rendering and
// poses stay exact). Exactly flush boxes jam: a released block boxed in by
// frozen neighbors gets pinned by overlap correction and stops a 40 u/s ball
// dead at the first wall. Measured on the seed-42 city: a radius-1 ball kept
// 8 of 39 u/s through the wall when flush, 34 of 39 with this clearance (3.2).
export const COLLIDER_SHRINK = 0.02;
const COLLIDER_HALF = 0.5 - COLLIDER_SHRINK;
const GROUND_HALF_EXTENT = 1000;
// Spacing between query samples along a mover's travel in one step.
const SAMPLE_SPACING = 0.5;
const MAX_SAMPLES = 8;
const IDENTITY = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

function assertVec3(v, name) {
  if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
    throw new Error(`${name} must be {x,y,z} with finite numbers, got ${JSON.stringify(v)}`);
  }
}

// Rotate vector v by unit quaternion q.
function rotate(q, v) {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

export function createPhysics(RAPIER, blocks, {
  shatterForce = SHATTER_FORCE,
  singlesBudget = SINGLES_BUDGET,
  maxBalls = MAX_BALLS,
  ballTimeoutSteps = BALL_TIMEOUT_STEPS,
  boundsMargin = BOUNDS_MARGIN,
  onBallRemoved = null,
} = {}) {
  if (!RAPIER || !RAPIER.World) throw new Error('createPhysics expects the initialized RAPIER namespace as its first argument');
  if (!Array.isArray(blocks)) throw new Error('createPhysics expects blocks to be an array of Block records');

  if (!(Number.isFinite(shatterForce) && shatterForce > 0)) throw new Error(`shatterForce must be a positive number, got ${shatterForce}`);
  if (!(Number.isInteger(singlesBudget) && singlesBudget >= 0)) throw new Error(`singlesBudget must be a non-negative integer, got ${singlesBudget}`);
  if (!(Number.isInteger(maxBalls) && maxBalls >= 1)) throw new Error(`maxBalls must be a positive integer, got ${maxBalls}`);
  if (!(Number.isInteger(ballTimeoutSteps) && ballTimeoutSteps >= 1)) throw new Error(`ballTimeoutSteps must be a positive integer, got ${ballTimeoutSteps}`);
  if (!(Number.isFinite(boundsMargin) && boundsMargin >= 0)) throw new Error(`boundsMargin must be a number >= 0, got ${boundsMargin}`);
  if (onBallRemoved !== null && typeof onBallRemoved !== 'function') throw new Error('onBallRemoved must be a function (ballBody) => void');

  const world = new RAPIER.World(GRAVITY);
  world.timestep = FIXED_DT;
  world.numSolverIterations = SOLVER_ITERATIONS;

  // Ground: top surface at y = 0. Not in blockByCollider, so release queries ignore it.
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(GROUND_HALF_EXTENT, 0.5, GROUND_HALF_EXTENT).setTranslation(0, -0.5, 0),
  );

  const bodies = new Array(blocks.length).fill(null); // block id -> its dynamic body (null while frozen)
  const homes = new Array(blocks.length);
  const blockByCollider = new Map(); // collider handle -> block id (frozen blocks only)
  const frozenColliders = new Array(blocks.length).fill(null); // block id -> its body-less collider (null once released)
  const offsets = new Array(blocks.length).fill(null); // block id -> local offset in its chunk (null: own body)
  blocks.forEach((block, index) => {
    if (block.id !== index) throw new Error(`block at index ${index} has id ${block.id}; expected id === array index`);
    for (const axis of ['x', 'y', 'z']) {
      if (!Number.isInteger(block[axis])) throw new Error(`block ${index} has non-integer ${axis}=${block[axis]}; expected an integer cell coordinate`);
    }
    const home = { x: block.x + 0.5, y: block.y + 0.5, z: block.z + 0.5 };
    homes[index] = home;
    const collider = world.createCollider(
      RAPIER.ColliderDesc.cuboid(COLLIDER_HALF, COLLIDER_HALF, COLLIDER_HALF).setTranslation(home.x, home.y, home.z),
    );
    frozenColliders[index] = collider;
    blockByCollider.set(collider.handle, index);
  });

  // Horizontal limits for balls: the blocks' bounding box grown by boundsMargin.
  const bounds = { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity };
  for (const b of blocks) {
    bounds.minX = Math.min(bounds.minX, b.x);
    bounds.maxX = Math.max(bounds.maxX, b.x + 1);
    bounds.minZ = Math.min(bounds.minZ, b.z);
    bounds.maxZ = Math.max(bounds.maxZ, b.z + 1);
  }
  bounds.minX -= boundsMargin; bounds.maxX += boundsMargin;
  bounds.minZ -= boundsMargin; bounds.maxZ += boundsMargin;

  const everReleased = new Set(); // ids released by any path; step() reports each at most once
  const releasedList = []; // the same ids in release order (render iterates this, not all blocks)
  const removedPoses = new Map(); // removed debris id -> its pose at removal
  const shatteredIds = new Set(); // live single bodies created by shattering
  const dynamicBlockIds = new Set(); // released blocks that act as movers
  const balls = []; // { body, age } oldest first
  const liveBalls = new Set(); // bodies in `balls`
  let stepCount = 0;
  const chunks = new Set(); // live chunks: { body, ids, half }
  const chunkByCollider = new Map(); // chunk collider handle -> chunk
  let shatteredSingles = 0;
  const eventQueue = new RAPIER.EventQueue(true);
  // Disabled bodies awaiting removal: collectGarbage drains it.
  const graveyard = [];
  // Consecutive steps with no block released (any path) and no mover at or above
  // MIN_IMPACT_SPEED. The game only collects garbage once this has run a while.
  let quiet = 0;

  function checkId(fn, id) {
    if (!Number.isInteger(id) || id < 0 || id >= bodies.length) throw new Error(`${fn}: expected a block id in [0, ${bodies.length}), got ${id}`);
  }

  // Takes a frozen block out of the world, waking any debris resting on it.
  function removeFrozen(id) {
    const collider = frozenColliders[id];
    blockByCollider.delete(collider.handle);
    world.removeCollider(collider, true);
    frozenColliders[id] = null;
  }

  function releaseBlock(id) {
    removeFrozen(id);
    const home = homes[id];
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(home.x, home.y, home.z));
    world.createCollider(RAPIER.ColliderDesc.cuboid(COLLIDER_HALF, COLLIDER_HALF, COLLIDER_HALF), body);
    bodies[id] = body;
    everReleased.add(id);
    releasedList.push(id);
    dynamicBlockIds.add(id);
    return body;
  }

  function fireBall({ position, velocity, radius, density = BALL_DENSITY }) {
    assertVec3(position, 'fireBall position');
    assertVec3(velocity, 'fireBall velocity');
    if (!(Number.isFinite(radius) && radius > 0)) throw new Error(`fireBall radius must be a positive number, got ${radius}`);
    if (!(Number.isFinite(density) && density > 0)) throw new Error(`fireBall density must be a positive number, got ${density}`);
    // No CCD (3.3, Q's call). Rapier's CCD stops a body at its first time of impact
    // each step but keeps its velocity, so a ball plowing through a wall of just-released
    // blocks advanced only ~0.03-0.27 of its 0.66 units per step and stalled inside the
    // building. Without it, the measured shots went through instead (seed-42 building 14:
    // radius 1 at 40 u/s now exits after 47 steps). The tear-through query
    // (collectHits) still releases every frozen block along the step's whole path.
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(position.x, position.y, position.z)
        .setLinvel(velocity.x, velocity.y, velocity.z)
        .setAngularDamping(BALL_ANGULAR_DAMPING),
    );
    world.createCollider(RAPIER.ColliderDesc.ball(radius).setDensity(density), body);
    while (balls.length >= maxBalls) removeBall(balls[0]);
    balls.push({ body, age: 0 });
    liveBalls.add(body);
    quiet = 0;
    return body;
  }

  function release(ids, options = {}) {
    const { velocity, angularVelocity } = options;
    if (velocity !== undefined) assertVec3(velocity, 'release velocity');
    if (angularVelocity !== undefined) assertVec3(angularVelocity, 'release angularVelocity');
    const released = [];
    for (const id of ids) {
      checkId('release', id);
      if (everReleased.has(id)) continue;
      const body = releaseBlock(id);
      if (velocity) body.setLinvel(velocity, true);
      if (angularVelocity) body.setAngvel(angularVelocity, true);
      released.push(id);
    }
    if (released.length > 0) quiet = 0;
    return released;
  }

  function releaseAsChunks(ids, options = {}) {
    const { velocity, angularVelocity, impulseFor } = options;
    if (velocity !== undefined) assertVec3(velocity, 'releaseAsChunks velocity');
    if (angularVelocity !== undefined) assertVec3(angularVelocity, 'releaseAsChunks angularVelocity');
    if (impulseFor !== undefined) {
      if (typeof impulseFor !== 'function') throw new Error('releaseAsChunks impulseFor must be a function (chunkCenter) => { velocity, angularVelocity }');
      if (velocity !== undefined || angularVelocity !== undefined) {
        throw new Error('releaseAsChunks: pass either impulseFor or velocity/angularVelocity, not both');
      }
    }
    const pending = new Set();
    for (const id of ids) {
      checkId('releaseAsChunks', id);
      if (!everReleased.has(id)) pending.add(id);
    }
    if (pending.size > 0) quiet = 0;
    const parts = partitionIntoChunks([...pending].map((id) => blocks[id]));
    for (const part of parts) {
      const half = { x: part.size.x / 2, y: part.size.y / 2, z: part.size.z / 2 };
      const center = { x: part.min.x + half.x, y: part.min.y + half.y, z: part.min.z + half.z };
      for (const id of part.ids) removeFrozen(id);
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(center.x, center.y, center.z));
      const desc = RAPIER.ColliderDesc.cuboid(half.x - COLLIDER_SHRINK, half.y - COLLIDER_SHRINK, half.z - COLLIDER_SHRINK);
      if (part.ids.length > 1) {
        // A single block can't break further, so only multi-block chunks report impacts.
        desc.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(shatterForce);
      }
      const collider = world.createCollider(desc, body);
      const chunk = { body, ids: part.ids, collider: collider.handle };
      chunks.add(chunk);
      chunkByCollider.set(collider.handle, chunk);
      for (const id of part.ids) {
        bodies[id] = body;
        offsets[id] = { x: homes[id].x - center.x, y: homes[id].y - center.y, z: homes[id].z - center.z };
        everReleased.add(id);
        releasedList.push(id);
      }
      if (velocity) body.setLinvel(velocity, true);
      if (angularVelocity) body.setAngvel(angularVelocity, true);
      if (impulseFor) {
        const impulse = impulseFor({ ...center });
        assertVec3(impulse?.velocity, 'releaseAsChunks impulseFor(...).velocity');
        assertVec3(impulse?.angularVelocity, 'releaseAsChunks impulseFor(...).angularVelocity');
        body.setLinvel(impulse.velocity, true);
        body.setAngvel(impulse.angularVelocity, true);
      }
    }
    return parts.length;
  }

  // Replace a chunk with one single-block body per block, carrying the chunk's motion.
  function shatter(chunk) {
    const t = chunk.body.translation();
    const q = chunk.body.rotation();
    const v = chunk.body.linvel();
    const w = chunk.body.angvel();
    chunkByCollider.delete(chunk.collider);
    chunks.delete(chunk);
    // Disable + queue rather than remove: removing a body was slow in a big world (3.2).
    chunk.body.setEnabled(false);
    graveyard.push(chunk.body);
    for (const id of chunk.ids) {
      const r = rotate(q, offsets[id]);
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(t.x + r.x, t.y + r.y, t.z + r.z)
          .setRotation(q)
          .setLinvel(v.x + (w.y * r.z - w.z * r.y), v.y + (w.z * r.x - w.x * r.z), v.z + (w.x * r.y - w.y * r.x))
          .setAngvel(w),
      );
      world.createCollider(RAPIER.ColliderDesc.cuboid(COLLIDER_HALF, COLLIDER_HALF, COLLIDER_HALF), body);
      bodies[id] = body;
      offsets[id] = null;
      dynamicBlockIds.add(id);
      shatteredIds.add(id);
    }
    shatteredSingles += chunk.ids.length;
  }

  // Slightly enlarged copy of the mover's shape.
  function queryShape(body) {
    const shape = body.collider(0).shape;
    if (shape.type === RAPIER.ShapeType.Ball) return new RAPIER.Ball(shape.radius + QUERY_MARGIN);
    if (shape.type === RAPIER.ShapeType.Cuboid) {
      const h = shape.halfExtents;
      return new RAPIER.Cuboid(h.x + QUERY_MARGIN, h.y + QUERY_MARGIN, h.z + QUERY_MARGIN);
    }
    throw new Error(`tear-through: unsupported mover shape type ${shape.type}`);
  }

  // Frozen block ids this mover is about to hit during the coming step (if strong enough).
  // Returns whether the mover is fast (speed >= MIN_IMPACT_SPEED), for quietSteps.
  function collectHits(body, hits, strength) {
    const v = body.linvel();
    const speed = Math.hypot(v.x, v.y, v.z);
    if (speed < MIN_IMPACT_SPEED) return false;
    if (body.mass() * speed < strength) return true;
    const shape = queryShape(body);
    const p = body.translation();
    const rot = body.rotation();
    const travel = speed * FIXED_DT;
    const samples = Math.min(MAX_SAMPLES, Math.max(1, Math.ceil(travel / SAMPLE_SPACING)));
    for (let i = 1; i <= samples; i++) {
      const t = (FIXED_DT * i) / samples;
      world.intersectionsWithShape(
        { x: p.x + v.x * t, y: p.y + v.y * t, z: p.z + v.z * t },
        rot,
        shape,
        (collider) => {
          const id = blockByCollider.get(collider.handle);
          if (id !== undefined && !everReleased.has(id)) hits.add(id);
          return true;
        },
        RAPIER.QueryFilterFlags.ONLY_FIXED,
        undefined,
        undefined,
        body,
      );
    }
    return true;
  }

  // --- lifecycle (3.5): everything is disabled and queued, never removed here ---
  function removeBall(entry) {
    onBallRemoved?.(entry.body);
    entry.body.setEnabled(false);
    graveyard.push(entry.body);
    liveBalls.delete(entry.body);
    balls.splice(balls.indexOf(entry), 1);
  }

  function ballOutOfWorld(body) {
    const p = body.translation();
    return p.y < BALL_FLOOR_Y || p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ;
  }

  function removeDebris(ids, body) {
    for (const id of ids) removedPoses.set(id, getBlockPose(id)); // before the body goes away
    body.setEnabled(false);
    graveyard.push(body);
    for (const id of ids) {
      if (dynamicBlockIds.delete(id) && shatteredIds.delete(id)) shatteredSingles--;
    }
  }

  function removeFallenDebris() {
    for (const id of [...dynamicBlockIds]) {
      if (bodies[id].translation().y < DEBRIS_FLOOR_Y) removeDebris([id], bodies[id]);
    }
    for (const chunk of [...chunks]) {
      if (chunk.body.translation().y < DEBRIS_FLOOR_Y) {
        chunks.delete(chunk);
        chunkByCollider.delete(chunk.collider);
        removeDebris(chunk.ids, chunk.body);
      }
    }
  }

  function updateLifecycle() {
    stepCount++;
    for (const entry of [...balls]) {
      entry.age++;
      if (entry.age >= ballTimeoutSteps || ballOutOfWorld(entry.body)) removeBall(entry);
    }
    if (stepCount % DEBRIS_CHECK_STEPS === 0) removeFallenDebris();
  }

  function step() {
    const hits = new Set();
    let fast = false;
    for (const { body } of balls) fast = collectHits(body, hits, BLOCK_STRENGTH) || fast;
    for (const id of dynamicBlockIds) fast = collectHits(bodies[id], hits, DEBRIS_STRENGTH) || fast;
    for (const chunk of chunks) fast = collectHits(chunk.body, hits, DEBRIS_STRENGTH) || fast;
    const released = [];
    for (const id of hits) {
      releaseBlock(id);
      released.push(id);
    }
    world.step(eventQueue);
    // Collect while draining; mutate the world only after the drain.
    const toShatter = new Set();
    eventQueue.drainContactForceEvents((event) => {
      if (event.totalForceMagnitude() <= shatterForce) return;
      for (const handle of [event.collider1(), event.collider2()]) {
        const chunk = chunkByCollider.get(handle);
        if (chunk) toShatter.add(chunk);
      }
    });
    let shattered = 0;
    for (const chunk of toShatter) {
      if (shatteredSingles + chunk.ids.length <= singlesBudget) {
        shatter(chunk);
        shattered++;
      }
    }
    updateLifecycle();
    quiet = fast || released.length > 0 || shattered > 0 ? 0 : quiet + 1;
    return released;
  }

  // Removes queued retired bodies until budgetMs has elapsed on `clock` (or the
  // queue is empty). Each removal cost ~120 us in the full seed-42 city (3.2), so the
  // caller spreads the work across quiet frames.
  function collectGarbage({ budgetMs, clock = () => performance.now() } = {}) {
    if (!(typeof budgetMs === 'number' && budgetMs >= 0)) throw new Error(`collectGarbage: budgetMs must be a number >= 0 (Infinity allowed), got ${budgetMs}`);
    const start = clock();
    let removed = 0;
    while (graveyard.length > 0 && clock() - start < budgetMs) {
      world.removeRigidBody(graveyard.pop());
      removed++;
    }
    return { removed, remaining: graveyard.length };
  }

  function firstHit(path, radius) {
    if (!(Number.isFinite(radius) && radius > 0)) throw new Error(`firstHit radius must be a positive number, got ${radius}`);
    const shape = new RAPIER.Ball(radius);
    const notABall = (collider) => !liveBalls.has(collider.parent());
    for (let index = 1; index < path.length; index++) {
      const a = path[index - 1];
      const b = path[index];
      const along = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
      // Cast as a velocity over 1 unit of time, so the time of impact is the fraction of the segment.
      const hit = world.castShape(a, IDENTITY, along, shape, 0, 1, true, undefined, undefined, undefined, undefined, notABall);
      if (!hit) continue;
      const t = hit.time_of_impact;
      return { index, position: { x: a.x + along.x * t, y: a.y + along.y * t, z: a.z + along.z * t } };
    }
    return null;
  }

  function getBlockPose(id) {
    checkId('getBlockPose', id);
    const removed = removedPoses.get(id);
    if (removed) return { position: { ...removed.position }, rotation: { ...removed.rotation } };
    if (!everReleased.has(id)) return { position: { ...homes[id] }, rotation: { ...IDENTITY } };
    const body = bodies[id];
    const p = body.translation();
    const r = body.rotation();
    const offset = offsets[id];
    if (offset) {
      const o = rotate(r, offset);
      return { position: { x: p.x + o.x, y: p.y + o.y, z: p.z + o.z }, rotation: { x: r.x, y: r.y, z: r.z, w: r.w } };
    }
    return { position: { x: p.x, y: p.y, z: p.z }, rotation: { x: r.x, y: r.y, z: r.z, w: r.w } };
  }

  return {
    world,
    fireBall,
    step,
    release,
    releaseAsChunks,
    collectGarbage,
    firstHit,
    retiredCount: () => graveyard.length,
    quietSteps: () => quiet,
    getBlockPose,
    isRemoved: (id) => {
      checkId('isRemoved', id);
      return removedPoses.has(id);
    },
    releasedIds: () => releasedList,
    isBallLive: (body) => liveBalls.has(body),
    isFrozen: (id) => {
      checkId('isFrozen', id);
      return !everReleased.has(id);
    },
    counts: () => ({ frozen: bodies.length - everReleased.size, dynamic: everReleased.size, balls: balls.length }),
    bodyCounts: () => ({
      bodies: dynamicBlockIds.size + chunks.size,
      chunks: chunks.size,
      shatteredSingles,
    }),
    dispose: () => {
      eventQueue.free();
      world.free();
    },
  };
}
