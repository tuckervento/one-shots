// How players move: limited acceleration, and bodies that don't overlap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { accelerate } from '../src/sim/motion.js';

const runner = () => ({ x: 0, y: 0, vx: 0, vy: 0, speed: 8, accel: 8 });

test('a player builds up to the speed they want and no further', () => {
  const p = runner();
  accelerate(p, 0, 8, 0.5);
  assert.ok(Math.abs(p.vy - 4) < 1e-9, `half a second at 8 yd/s^2 should give 4 yd/s, got ${p.vy}`);
  for (let i = 0; i < 60; i++) accelerate(p, 0, 8, 1 / 30);
  assert.ok(Math.abs(p.vy - 8) < 1e-9, `should settle at 8 yd/s, got ${p.vy}`);
});
