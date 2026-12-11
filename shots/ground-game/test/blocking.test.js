// Blocks: who can hold whom, who wins, and how long it lasts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blockEdge, canEngage, latchChance, sealDirection, shedRate } from '../src/sim/blocking.js';

test('a blocker only gets hold of a defender from the runner\'s side: no blocks in the back', () => {
  const carrier = { x: 0, y: -5 };
  const defender = { x: 0, y: 1 };
  assert.ok(canEngage({ x: 0, y: 0.2 }, defender, carrier), 'between the runner and the defender');
  assert.ok(!canEngage({ x: 0, y: 1.8 }, defender, carrier), 'behind the defender');
  assert.ok(!canEngage({ x: 0, y: -0.5 }, defender, carrier), 'out of reach');
});

test('a stronger blocker wins, a second one helps, and a beaten block comes apart sooner', () => {
  assert.ok(blockEdge([1.4], 1, 0) > 0 && blockEdge([0.7], 1, 0) < 0);
  assert.ok(blockEdge([1, 0.8], 1, 0) > blockEdge([1], 1, 0));
  const plain = { doubled: false, near: false, past: false };
  assert.ok(shedRate(-0.2, plain) > shedRate(0, plain) && shedRate(0, plain) > shedRate(0.2, plain));
  assert.ok(shedRate(0, { ...plain, doubled: true }) < shedRate(0, plain));
  assert.ok(shedRate(0, { ...plain, past: true }) > shedRate(0, plain), 'once the runner is by, nobody stays blocked for long');
});

test('a blocker works his body between the defender and the running lane', () => {
  const lane = [{ x: 3, y: -5 }, { x: 3, y: 10 }];
  const from = sealDirection({ x: 0, y: 1 }, { x: 0, y: 1 }, lane, 0.2);
  assert.ok(from.x < 0 && from.y > 0, `should turn him away from a lane on his right, got ${from.x}, ${from.y}`);
  const far = sealDirection({ x: 0, y: 1 }, { x: -20, y: 1 }, lane, 0.2);
  assert.deepEqual(far, { x: 0, y: 1 }, 'nothing to seal a long way from the run');
});

test('a defender at full speed is harder to get hold of than one standing still', () => {
  assert.ok(latchChance(0) > latchChance(2));
  assert.ok(latchChance(100) >= 0.4 && latchChance(-100) <= 0.97);
});
