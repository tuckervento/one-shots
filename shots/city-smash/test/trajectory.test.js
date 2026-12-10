import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRAVITY } from '../src/physics.js';
import { groundContactTime, sampleTrajectory, launchOrigin, SPAWN_CLEARANCE } from '../src/trajectory.js';

// A typical shot: from the muzzle height, forward, up a little and to the side.
const SHOT = { position: { x: 0, y: 2, z: 0 }, velocity: { x: 30, y: 12, z: -5 }, radius: 1 };

const expectedAt = ({ position, velocity }, t) => ({
  x: position.x + velocity.x * t + 0.5 * GRAVITY.x * t * t,
  y: position.y + velocity.y * t + 0.5 * GRAVITY.y * t * t,
  z: position.z + velocity.z * t + 0.5 * GRAVITY.z * t * t,
});

test('every sampled point lies on p0 + v t + 1/2 g t^2 at its own t, evenly spaced in time from 0', () => {
  const points = sampleTrajectory(SHOT);
  assert.ok(points.length > 10, `only ${points.length} points`);
  assert.equal(points[0].t, 0);
  const dt = points[1].t - points[0].t;
  points.forEach((p, i) => {
    const want = expectedAt(SHOT, p.t);
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(p[axis] - want[axis]) < 1e-9, `point ${i} ${axis}=${p[axis]} vs ${want[axis]} at t=${p.t}`);
    }
    if (i > 0) assert.ok(Math.abs(p.t - points[i - 1].t - dt) < 1e-9, `uneven time step at point ${i}`);
  });
});

test('the arc ends where the ball touches the ground: y = radius, at groundContactTime', () => {
  const points = sampleTrajectory(SHOT);
  const last = points[points.length - 1];
  assert.equal(last.y, SHOT.radius);
  // Solve 2 + 12 t - 4.905 t^2 = 1 for its positive root, written out independently.
  const g = 9.81;
  const want = (12 + Math.sqrt(12 * 12 + 2 * g * (2 - 1))) / g;
  assert.ok(Math.abs(groundContactTime(SHOT) - want) < 1e-12, `contact time ${groundContactTime(SHOT)} vs ${want}`);
  assert.equal(last.t, groundContactTime(SHOT));
  // Every earlier point is still above ground contact.
  for (const p of points.slice(1, -1)) assert.ok(p.y > SHOT.radius, `point at t=${p.t} is at y=${p.y}`);
});

test('points are about `spacing` apart along the arc, and maxPoints caps the count', () => {
  const points = sampleTrajectory(SHOT); // default spacing 1
  const gaps = points.slice(1).map((p, i) => Math.hypot(p.x - points[i].x, p.y - points[i].y, p.z - points[i].z));
  // The segment count is rounded up, so the average gap is at most `spacing`.
  const mean = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
  assert.ok(mean >= 0.95 && mean <= 1, `average gap ${mean}`);
  // Points are even in TIME, so each gap tracks the ball's speed, which varies about
  // +-5% along this arc (30.4 u/s at the top, 33.0 u/s at the end).
  for (const gap of gaps) assert.ok(Math.abs(gap - mean) <= 0.1 * mean, `gap ${gap} vs average ${mean}`);
  // An 80 u/s lob at 45 degrees is ~650 units long: capped.
  const lob = { position: { x: 0, y: 2, z: 0 }, velocity: { x: 56.6, y: 56.6, z: 0 }, radius: 1 };
  assert.equal(sampleTrajectory({ ...lob, maxPoints: 50 }).length, 50);
  assert.equal(sampleTrajectory(lob).length, 300);
});

test('bad input throws instead of drawing a wrong arc', () => {
  assert.throws(() => sampleTrajectory({ ...SHOT, position: { x: 0, y: 0.5, z: 0 } }), /starts below ground contact/);
  assert.throws(() => sampleTrajectory({ ...SHOT, gravity: { x: 0, y: 9.81, z: 0 } }), /gravity must point down/);
  assert.throws(() => sampleTrajectory({ ...SHOT, velocity: { x: NaN, y: 0, z: 0 } }), /velocity must be/);
  assert.throws(() => sampleTrajectory({ ...SHOT, radius: 0 }), /radius must be a positive number/);
  assert.throws(() => sampleTrajectory({ ...SHOT, spacing: 0 }), /spacing must be a positive number/);
  assert.throws(() => sampleTrajectory({ ...SHOT, maxPoints: 1 }), /maxPoints must be an integer >= 2/);
});

test('launchOrigin lifts a big ball clear of the ground and leaves a small one at the barrel tip', () => {
  const tip = { x: 2.5, y: 2.4, z: -0.3 };
  assert.deepEqual(launchOrigin(tip, 1), tip);
  assert.deepEqual(launchOrigin(tip, 3), { x: 2.5, y: 3 + SPAWN_CLEARANCE, z: -0.3 });
  // The lifted origin is a valid arc start (not below ground contact).
  assert.doesNotThrow(() => sampleTrajectory({ position: launchOrigin(tip, 3), velocity: { x: 20, y: -5, z: 0 }, radius: 3 }));
  assert.throws(() => launchOrigin(tip, -1), /radius must be a positive number/);
});
