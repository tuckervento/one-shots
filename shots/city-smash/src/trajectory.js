// Ballistic path of a launched ball (PLAN 3.3). Pure: no three.js, no DOM, so it
// runs under node --test. Uses physics.js's GRAVITY so the preview arc and the
// simulated ball fall the same way. The arc ends where the ball first touches
// the ground (y = 0), i.e. where its center is at y = radius.
import { GRAVITY } from './physics.js';

// A spawned ball's center sits at least this far above ground contact.
export const SPAWN_CLEARANCE = 0.05;
// Segments used to measure the arc's length when choosing how many points to sample.
const LENGTH_SEGMENTS = 64;

function assertVec3(v, name) {
  if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
    throw new Error(`${name} must be {x,y,z} with finite numbers, got ${JSON.stringify(v)}`);
  }
}

function assertRadius(radius) {
  if (!(Number.isFinite(radius) && radius > 0)) throw new Error(`radius must be a positive number, got ${radius}`);
}

function positionAt({ position: p, velocity: v, gravity: g }, t) {
  return {
    x: p.x + v.x * t + 0.5 * g.x * t * t,
    y: p.y + v.y * t + 0.5 * g.y * t * t,
    z: p.z + v.z * t + 0.5 * g.z * t * t,
  };
}

/**
 * Time (s) until the ball's center first comes down to y = radius.
 * @throws if the ball starts below that height, gravity doesn't point down, or an input isn't finite
 */
export function groundContactTime({ position, velocity, radius, gravity = GRAVITY }) {
  assertVec3(position, 'position');
  assertVec3(velocity, 'velocity');
  assertVec3(gravity, 'gravity');
  assertRadius(radius);
  if (!(gravity.y < 0)) throw new Error(`gravity must point down (gravity.y < 0), got ${gravity.y}`);
  const height = position.y - radius;
  if (height < 0) throw new Error(`the ball starts below ground contact: center y ${position.y} < radius ${radius}`);
  const g = -gravity.y;
  return (velocity.y + Math.sqrt(velocity.y * velocity.y + 2 * g * height)) / g;
}

/**
 * Points along the path, evenly spaced in time from t = 0 to ground contact:
 * about one per `spacing` units of arc length, at most `maxPoints`.
 * @returns {Array<{x:number, y:number, z:number, t:number}>} the last point has y === radius
 */
export function sampleTrajectory({ position, velocity, radius, gravity = GRAVITY, spacing = 1, maxPoints = 300 }) {
  const end = groundContactTime({ position, velocity, radius, gravity });
  if (!(Number.isFinite(spacing) && spacing > 0)) throw new Error(`spacing must be a positive number, got ${spacing}`);
  if (!(Number.isInteger(maxPoints) && maxPoints >= 2)) throw new Error(`maxPoints must be an integer >= 2, got ${maxPoints}`);
  const path = { position, velocity, gravity };

  let length = 0;
  let previous = positionAt(path, 0);
  for (let i = 1; i <= LENGTH_SEGMENTS; i++) {
    const next = positionAt(path, (end * i) / LENGTH_SEGMENTS);
    length += Math.hypot(next.x - previous.x, next.y - previous.y, next.z - previous.z);
    previous = next;
  }

  const segments = Math.min(maxPoints - 1, Math.max(1, Math.ceil(length / spacing)));
  const points = [];
  for (let i = 0; i <= segments; i++) {
    const t = (end * i) / segments;
    points.push({ ...positionAt(path, t), t });
  }
  points[segments].y = radius; // exact, rather than radius +- rounding
  return points;
}

/** Where a ball of this radius spawns: the barrel tip, lifted if needed so the ball starts clear of the ground. */
export function launchOrigin(tip, radius) {
  assertVec3(tip, 'tip');
  assertRadius(radius);
  return { x: tip.x, y: Math.max(tip.y, radius + SPAWN_CLEARANCE), z: tip.z };
}
