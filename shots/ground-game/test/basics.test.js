// rng, bodies, exchange and presets: the small pure modules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER_IDS, defaultRatings, validatePlay } from '../src/sim/contract.js';
import { bell, playerStream } from '../src/sim/rng.js';
import { bodyFor } from '../src/sim/bodies.js';
import { exchangeMode } from '../src/sim/exchange.js';
import { I_FORM, PRESETS, makePlay } from '../src/sim/presets.js';

const take = (rand, n) => Array.from({ length: n }, () => rand());

test('playerStream repeats for the same seed and player, and differs across both', () => {
  assert.deepEqual(take(playerStream(7, 3), 5), take(playerStream(7, 3), 5));
  assert.notDeepEqual(take(playerStream(7, 3), 5), take(playerStream(7, 4), 5));
  assert.notDeepEqual(take(playerStream(7, 3), 5), take(playerStream(8, 3), 5));
});

test('first draws across consecutive seeds are spread evenly, so seeds 1-100 are a fair sample', () => {
  const firsts = Array.from({ length: 1000 }, (_, i) => playerStream(i + 1, 10)());
  const mean = firsts.reduce((a, b) => a + b) / firsts.length;
  assert.ok(Math.abs(mean - 0.5) < 0.04, `mean of first draws was ${mean}`);
  for (let bin = 0; bin < 10; bin++) {
    const count = firsts.filter((v) => Math.floor(v * 10) === bin).length;
    assert.ok(count > 60 && count < 140, `bin ${bin} holds ${count} of 1000`);
  }
});

test('bell noise stays inside (-1.5, 1.5) and centers on 0', () => {
  const rand = playerStream(1, 0);
  const draws = Array.from({ length: 2000 }, () => bell(rand));
  assert.ok(draws.every((v) => v > -1.5 && v < 1.5));
  assert.ok(Math.abs(draws.reduce((a, b) => a + b) / draws.length) < 0.05);
});

test('size makes every player heavier and stronger but slower', () => {
  const big = defaultRatings();
  big.offense.size = big.defense.size = 100;
  for (const id of PLAYER_IDS) {
    const base = bodyFor(id, defaultRatings());
    const large = bodyFor(id, big);
    assert.ok(large.mass > base.mass && large.power > base.power, `${id} should gain mass and power`);
    assert.ok(large.speed < base.speed && large.accel < base.accel, `${id} should lose speed`);
  }
});

test('strength adds power and changes nothing else', () => {
  const strong = defaultRatings();
  strong.overrides.LG = { strength: 100 };
  const { power: basePower, ...base } = bodyFor('LG', defaultRatings());
  const { power, ...rest } = bodyFor('LG', strong);
  assert.ok(power > basePower);
  assert.deepEqual(rest, base);
});

test('exchangeMode: handoff near the QB, pitch when wide, keep when the QB carries', () => {
  assert.equal(exchangeMode(makePlay(I_FORM, 'HB', { HB: [[0.8, -5], [3.2, -1]] })), 'handoff');
  assert.equal(exchangeMode(makePlay(I_FORM, 'HB', { HB: [[8, -7], [14, -3], [15, 6]] })), 'pitch');
  assert.equal(exchangeMode(makePlay(I_FORM, 'QB')), 'keep');
});

test('a carrier with no arrow is treated as running straight ahead', () => {
  assert.equal(exchangeMode(makePlay(I_FORM, 'HB')), 'handoff'); // directly behind the QB
  assert.equal(exchangeMode(makePlay(I_FORM, 'X')), 'pitch'); // 16 yards wide
});

test('every preset is a valid play with a unique key', () => {
  for (const preset of PRESETS) assert.doesNotThrow(() => validatePlay(preset.play), preset.key);
  assert.equal(new Set(PRESETS.map((p) => p.key)).size, PRESETS.length);
});
