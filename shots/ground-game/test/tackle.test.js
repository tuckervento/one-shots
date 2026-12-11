import test from 'node:test';
import assert from 'node:assert/strict';
import { fallForward, tackleChance } from '../src/sim/tackle.js';

test('a tackle is likelier with help, and less likely against power, from behind or while blocked', () => {
  const base = { tacklerPower: 0.9, carrierPower: 0.85, helpers: 0, behind: false, blocked: false };
  const p = tackleChance(base);
  assert.ok(p > 0.6 && p < 0.95, `a clean shot should usually work, got ${p}`);
  assert.ok(tackleChance({ ...base, helpers: 1 }) > p);
  assert.ok(tackleChance({ ...base, carrierPower: 1.2 }) < p);
  assert.ok(tackleChance({ ...base, behind: true }) < p);
  assert.ok(tackleChance({ ...base, blocked: true }) < p / 2);
});

test('a runner with speed and weight falls forward further, and never backward', () => {
  const base = { vy: 4, carrierMass: 212, tacklerMass: 240, helpers: 0 };
  assert.ok(fallForward({ ...base, vy: 8 }) > fallForward(base));
  assert.ok(fallForward({ ...base, carrierMass: 250 }) > fallForward(base));
  assert.ok(fallForward({ ...base, helpers: 2 }) < fallForward(base));
  assert.ok(fallForward({ ...base, vy: -8, helpers: 4 }) === 0);
});
