import test from 'node:test';
import assert from 'node:assert/strict';
import { HZ, INDEX, PLAYER_COUNT, STATE } from '../src/sim/contract.js';
import { makeFakeRecording } from './fixtures/fakeRecording.js';
import {
  angleDiff, smoothAngle, headingOf, computeFocus, computeFacing, computeDown, computeLean, computeGait, computeSpeed, expSmooth,
} from '../src/playback/motion.js';

const rec = makeFakeRecording();

test('angleDiff takes the short way round', () => {
  // angleDiff(to, from): from 3.0 to -3.0 is a short positive turn through pi
  assert.ok(Math.abs(angleDiff(-3.0, 3.0) - (2 * Math.PI - 6.0)) < 1e-9);
  assert.ok(Math.abs(angleDiff(3.0, -3.0) + (2 * Math.PI - 6.0)) < 1e-9);
  assert.equal(angleDiff(1, 1), 0);
});

test('smoothAngle moves toward the target by the exponential fraction, across the wrap', () => {
  const next = smoothAngle(3.0, -3.0, 0.15, 0.15); // tau == dt: closes 1 - 1/e of the gap
  const gap = 2 * Math.PI - 6.0;
  assert.ok(Math.abs(angleDiff(-3.0, next) - gap * Math.exp(-1)) < 1e-9);
  assert.equal(smoothAngle(0.4, 0.4, 0.1, 0.15), 0.4);
});

test('expSmooth is frame-rate independent', () => {
  const once = expSmooth(0, 10, 0.2, 0.3);
  const twice = expSmooth(expSmooth(0, 10, 0.1, 0.3), 10, 0.1, 0.3);
  assert.ok(Math.abs(once - twice) < 1e-9);
});

test('headingOf: 0 is downfield (+y), positive turns toward +x', () => {
  assert.equal(headingOf(0, 1), 0);
  assert.ok(Math.abs(headingOf(1, 0) - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(Math.abs(headingOf(0, -1)) - Math.PI) < 1e-9);
});

test('focus follows the holder, and covers the flight to the next holder', () => {
  const focus = computeFocus(rec.holder);
  assert.equal(focus.length, rec.ticks);
  assert.equal(focus[0], INDEX.QB);
  const exchange = rec.events.find((e) => e.type === 'exchange').tick;
  const inFlight = rec.holder.findIndex((h) => h === -1);
  assert.ok(inFlight >= exchange - 1);
  assert.equal(focus[inFlight], INDEX.HB); // already on the runner while the ball is pitched
  assert.equal(focus[rec.ticks - 1], INDEX.HB);
  assert.ok(focus.every((f) => f >= 0));
});

test('focus with the ball loose to the very end keeps the last holder', () => {
  const holder = Int8Array.from([3, 3, -1, -1]);
  assert.deepEqual([...computeFocus(holder)], [3, 3, 3, 3]);
});

test('facing: starts offense downfield, defense toward the offense', () => {
  const facing = computeFacing(rec);
  assert.ok(Math.abs(facing[INDEX.C]) < 1e-6);
  assert.ok(Math.abs(Math.abs(facing[INDEX.DE1]) - Math.PI) < 1e-6);
});

test('facing never jitters: no player turns more than a smoothed step per tick', () => {
  const facing = computeFacing(rec);
  let worst = 0;
  for (let t = 1; t < rec.ticks; t++) {
    for (let i = 0; i < PLAYER_COUNT; i++) {
      worst = Math.max(worst, Math.abs(angleDiff(facing[t * PLAYER_COUNT + i], facing[(t - 1) * PLAYER_COUNT + i])));
    }
  }
  // tau 0.15 s at 30 Hz closes ~18% of a gap per tick, so a half-turn (pi) moves at most ~0.6 rad.
  assert.ok(worst < 0.7, `largest per-tick turn was ${worst}`);
});

test('engaged players end up facing their foe', () => {
  const facing = computeFacing(rec);
  const t = Math.round(1.5 * HZ); // well into the blocks
  const lt = INDEX.LT;
  const foe = rec.foe[t * PLAYER_COUNT + lt];
  assert.equal(foe, INDEX.DE1);
  const dx = rec.pos[(t * PLAYER_COUNT + foe) * 2] - rec.pos[(t * PLAYER_COUNT + lt) * 2];
  const dy = rec.pos[(t * PLAYER_COUNT + foe) * 2 + 1] - rec.pos[(t * PLAYER_COUNT + lt) * 2 + 1];
  assert.ok(Math.abs(angleDiff(facing[t * PLAYER_COUNT + lt], headingOf(dx, dy))) < 0.15);
});

test('moving players face where they run', () => {
  const facing = computeFacing(rec);
  const t = Math.round(3 * HZ);
  const hb = INDEX.HB;
  const vx = rec.pos[((t + 3) * PLAYER_COUNT + hb) * 2] - rec.pos[((t - 3) * PLAYER_COUNT + hb) * 2];
  const vy = rec.pos[((t + 3) * PLAYER_COUNT + hb) * 2 + 1] - rec.pos[((t - 3) * PLAYER_COUNT + hb) * 2 + 1];
  assert.ok(Math.abs(angleDiff(facing[t * PLAYER_COUNT + hb], headingOf(vx, vy))) < 0.5);
});

test('down amount: 0 on their feet, rises to 1 when DOWN, and falls again if they recover', () => {
  const down = computeDown(rec);
  const will = INDEX.WILL;
  const at = (s) => down[Math.round(s * HZ) * PLAYER_COUNT + will];
  assert.equal(at(1), 0);
  assert.ok(at(2.6 + 0.05) > 0 && at(2.6 + 0.05) < 1, 'partway down just after going down');
  assert.equal(at(3.2), 1);
  assert.equal(at(4.9), 0, 'back on his feet');
  for (const v of down) assert.ok(v >= 0 && v <= 1);
});

test('lean: engaged players lean in, free players do not', () => {
  const lean = computeLean(rec);
  const t = Math.round(1.5 * HZ);
  assert.equal(lean[t * PLAYER_COUNT + INDEX.LT], 1);
  assert.equal(lean[t * PLAYER_COUNT + INDEX.HB], 0);
  assert.equal(lean[0 * PLAYER_COUNT + INDEX.LT], 0);
});

test('gait is distance travelled: monotone, and flat while standing', () => {
  const gait = computeGait(rec);
  const hb = INDEX.HB;
  for (let t = 1; t < rec.ticks; t++) {
    assert.ok(gait[t * PLAYER_COUNT + hb] >= gait[(t - 1) * PLAYER_COUNT + hb]);
  }
  // HB moved 0 -> end: 7 yards laterally + 18 downfield, so well over 18 yards in total.
  assert.ok(gait[(rec.ticks - 1) * PLAYER_COUNT + hb] > 18);
  assert.equal(gait[0 * PLAYER_COUNT + hb], 0);
});

test('speed matches how fast the carrier really moves', () => {
  const speed = computeSpeed(rec);
  // HB runs from (3.6, 0) to (4.4, 5) over 1 s in the fake: about 5.06 yd/s.
  const t = Math.round(2.1 * HZ);
  assert.ok(Math.abs(speed[t * PLAYER_COUNT + INDEX.HB] - 5.06) < 0.5);
  assert.ok(speed.every((s) => s >= 0 && Number.isFinite(s)));
});

test('precomputed arrays are finite and sized ticks * 22', () => {
  for (const array of [computeFacing(rec), computeDown(rec), computeLean(rec), computeGait(rec)]) {
    assert.equal(array.length, rec.ticks * PLAYER_COUNT);
    assert.ok(array.every(Number.isFinite));
  }
  assert.equal(STATE.DOWN, 2);
});
