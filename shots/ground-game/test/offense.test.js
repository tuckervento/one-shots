// How the offense follows the arrows that were drawn for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { followArrows } from '../src/sim/offense.js';

test('the faster a player is going, the earlier he turns for the next point on his arrow', () => {
  const legAfter = (speed, x) => {
    const p = { index: 1, offense: true, x, y: 0, vx: speed, vy: 0, start: { x: 0, y: 0 }, path: [{ x: 4, y: 0 }, { x: 4, y: 10 }], leg: 0 };
    followArrows({ players: [p], runner: 5, holder: -1, mesh: null });
    return p.leg;
  };
  assert.equal(legAfter(1, 2.6), 0, 'jogging, he still has a way to go to the corner');
  assert.equal(legAfter(7, 2.6), 1, 'sprinting, he has to start turning now');
  assert.equal(legAfter(7, 1), 0);
});
