import test from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS } from '../src/sim/presets.js';
import { MAX_X, MAX_OFFENSE_Y, MIN_OFFENSE_Y, MAX_PATH_POINTS, validatePlay } from '../src/sim/contract.js';
import { movePlayer, setPath, clearPath, setCarrier, simplifyPath } from '../src/board/logic.js';

const START = { x: 0, y: 0 };
const power = PRESETS.find((p) => p.key === 'power').play;
const get = (play, id) => play.players.find((p) => p.id === id);

test('movePlayer moves the player and translates their path by the same amount', () => {
  const before = get(power, 'HB');
  const moved = get(movePlayer(power, 'HB', before.x + 2, before.y - 1), 'HB');
  assert.equal(moved.x, before.x + 2);
  assert.equal(moved.y, before.y - 1);
  moved.path.forEach((pt, i) => {
    assert.ok(Math.abs(pt.x - (before.path[i].x + 2)) < 1e-9);
    assert.ok(Math.abs(pt.y - (before.path[i].y - 1)) < 1e-9);
  });
});

test('movePlayer never mutates the old play and leaves others alone', () => {
  const snapshot = JSON.stringify(power);
  const next = movePlayer(power, 'HB', 3, -3);
  assert.equal(JSON.stringify(power), snapshot);
  assert.equal(get(next, 'FB'), get(power, 'FB'));
});

test('movePlayer clamps to the contract limits, and the path moves by the clamped amount', () => {
  const hb = get(power, 'HB');
  const far = get(movePlayer(power, 'HB', 99, 99), 'HB');
  assert.equal(far.x, MAX_X);
  assert.equal(far.y, MAX_OFFENSE_Y);
  assert.ok(Math.abs(far.path[0].x - (hb.path[0].x + MAX_X - hb.x)) < 1e-9);
  const deep = get(movePlayer(power, 'HB', -99, -99), 'HB');
  assert.equal(deep.x, -MAX_X);
  assert.equal(deep.y, MIN_OFFENSE_Y);
  validatePlay(movePlayer(power, 'HB', 99, 99));
});

test('movePlayer throws on an unknown id', () => {
  assert.throws(() => movePlayer(power, 'DE1', 0, -3), /DE1/);
});

test('simplifyPath keeps short paths and drops points that sit on the line', () => {
  const pts = [{ x: 0, y: 1 }, { x: 0, y: 2 }, { x: 0, y: 3 }];
  assert.deepEqual(simplifyPath(pts, START), [{ x: 0, y: 3 }]);
  const bend = [{ x: 0, y: 2 }, { x: 0, y: 4 }, { x: 3, y: 4 }];
  assert.deepEqual(simplifyPath(bend, START), [{ x: 0, y: 4 }, { x: 3, y: 4 }]);
});

test('simplifyPath of a dense freehand curve gives at most 12 points and keeps the end', () => {
  const dense = Array.from({ length: 300 }, (_, i) => ({ x: 5 * Math.sin(i / 20), y: i / 10 }));
  const out = simplifyPath(dense, START);
  assert.ok(out.length <= MAX_PATH_POINTS && out.length >= 4, `got ${out.length}`);
  assert.deepEqual(out[out.length - 1], dense[dense.length - 1]);
});

test('simplifyPath with no points returns none', () => {
  assert.deepEqual(simplifyPath([]), []);
});

test('setPath replaces the old arrow; clearPath empties it; both stay valid', () => {
  const drawn = setPath(power, 'FB', [{ x: 1, y: 1 }, { x: 2, y: 5 }]);
  assert.deepEqual(get(drawn, 'FB').path, [{ x: 1, y: 1 }, { x: 2, y: 5 }]);
  validatePlay(drawn);
  assert.deepEqual(get(clearPath(drawn, 'FB'), 'FB').path, []);
});

test('setCarrier changes the carrier but refuses C', () => {
  assert.equal(setCarrier(power, 'FB').carrier, 'FB');
  assert.throws(() => setCarrier(power, 'C'), /C/);
});
