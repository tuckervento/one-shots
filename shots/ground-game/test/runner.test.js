// The ball carrier's eyes: which way he decides to run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseHeading } from '../src/sim/runner.js';

const UPFIELD = { x: 0, y: 1 };
const runner = (extra) => ({ x: 0, y: 2, vx: 0, vy: 6, speed: 8, ...extra });
const defender = (x, y) => ({ x, y, vx: 0, vy: 0, offense: false, down: false, block: null });
const degrees = (theta) => (theta * 180) / Math.PI;

test('with nobody in the way he runs straight upfield', () => {
  const theta = chooseHeading(runner(), [], UPFIELD);
  assert.ok(Math.abs(degrees(theta) - 90) < 7, `heading ${degrees(theta)}`);
});

test('he cuts away from a free defender, but stays on course', () => {
  const theta = chooseHeading(runner(), [defender(0.4, 5)], UPFIELD);
  assert.ok(degrees(theta) > 95 && degrees(theta) < 160, `should cut left but still gain ground, heading ${degrees(theta)}`);
});

test('behind the line he sticks to the arrow; past it he follows daylight', () => {
  const right = { x: 1, y: 0 };
  const behind = degrees(chooseHeading(runner({ y: -4, vx: 4, vy: 4 }), [], right));
  const past = degrees(chooseHeading(runner({ y: 4, vx: 4, vy: 4 }), [], right));
  assert.ok(behind < past, `behind the line ${behind}, past it ${past}`);
});
