import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFixedStepper, frameStats, createFrameWindow, parseBenchCount } from '../src/loop.js';

// dt = 0.125 is exactly representable in binary, so the arithmetic below is exact.
test('stepper runs one step per dt of elapsed time and carries the remainder', () => {
  let calls = 0;
  const stepper = createFixedStepper(() => calls++, 0.125, 2);
  assert.equal(stepper.advance(0.0625), 0);
  assert.equal(stepper.advance(0.0625), 1);
  assert.equal(calls, 1);
  assert.equal(stepper.advance(0.1875), 1); // 0.1875 -> one step, 0.0625 left
  assert.equal(stepper.advance(0.0625), 1);
  assert.equal(calls, 3);
});

test('stepper caps steps per advance and drops the backlog beyond the cap', () => {
  let calls = 0;
  const stepper = createFixedStepper(() => calls++, 0.125, 2);
  assert.equal(stepper.advance(10), 2); // 80 steps of time, only 2 run
  assert.equal(calls, 2);
  assert.equal(stepper.advance(0), 0); // backlog was dropped, nothing owed
  assert.equal(stepper.advance(0.125), 1);
});

test('stepper catches up with more steps only while this advance has been quick', () => {
  let time = 0;
  let cost = 1; // ms each step takes
  const stepper = createFixedStepper(() => { time += cost; }, 0.125, 2, { catchUpMs: 8, now: () => time });
  assert.equal(stepper.advance(0.25), 2, 'quick steps: both run, so no time is lost');
  cost = 20;
  assert.equal(stepper.advance(0.25), 1, 'a slow step: no catch-up, the game slows down instead');
  assert.equal(stepper.advance(0), 0, 'and the missed step is dropped, not owed');
  cost = 1;
  assert.equal(stepper.advance(0.25), 2, 'catches up again once steps are quick');
});

test('stepper rejects bad arguments loudly', () => {
  assert.throws(() => createFixedStepper(() => {}, 0, 2), /dt/);
  assert.throws(() => createFixedStepper(() => {}, 0.1, 0), /maxSteps/);
  assert.throws(() => createFixedStepper(null, 0.1, 2), /stepFn/);
  const stepper = createFixedStepper(() => {}, 0.1, 2);
  assert.throws(() => stepper.advance(-1), /elapsedSeconds/);
  assert.throws(() => stepper.advance(NaN), /elapsedSeconds/);
});

test('frameStats computes count, mean, nearest-rank p95 and max (order-independent)', () => {
  // 1..20 shuffled: mean 10.5, p95 = ceil(0.95*20) = 19th value = 19, max 20.
  const times = [7, 3, 20, 1, 12, 9, 15, 2, 18, 5, 11, 4, 19, 8, 14, 6, 17, 10, 13, 16];
  const stats = frameStats(times);
  assert.deepEqual(stats, { frames: 20, avg: 10.5, p95: 19, max: 20 });
  assert.equal(times[0], 7, 'input must not be mutated');
  assert.deepEqual(frameStats([4]), { frames: 1, avg: 4, p95: 4, max: 4 });
});

test('frameStats rejects empty or invalid input loudly', () => {
  assert.throws(() => frameStats([]), /non-empty/);
  assert.throws(() => frameStats([1, NaN]), /finite/);
  assert.throws(() => frameStats([-1]), /finite/);
});

test('frame window reports avg and min fps over only the last N seconds', () => {
  const window5 = createFrameWindow(5);
  assert.deepEqual(window5.summary(), { fpsAvg: 0, fpsMin: 0, frames: 0 });
  window5.push(0.5); // one slow frame (2 fps)...
  for (let i = 0; i < 8; i++) window5.push(0.5); // ...then 4.0 s more: total 4.5 s
  let s = window5.summary();
  assert.equal(s.frames, 9);
  assert.equal(s.fpsAvg, 2);
  assert.equal(s.fpsMin, 2);
  // 10 frames of 0.25 s push the 0.5 s frames out; only 0.25 s frames remain.
  for (let i = 0; i < 20; i++) window5.push(0.25);
  s = window5.summary();
  assert.equal(s.fpsAvg, 4);
  assert.equal(s.fpsMin, 4);
});

test('parseBenchCount accepts a positive integer within the block count', () => {
  assert.equal(parseBenchCount('1000', 2544), 1000);
  assert.equal(parseBenchCount('2544', 2544), 2544);
});

test('parseBenchCount throws a clear error for bad values', () => {
  assert.throws(() => parseBenchCount('0', 2544), /positive integer/);
  assert.throws(() => parseBenchCount('-5', 2544), /positive integer/);
  assert.throws(() => parseBenchCount('1.5', 2544), /positive integer/);
  assert.throws(() => parseBenchCount('abc', 2544), /positive integer/);
  assert.throws(() => parseBenchCount('', 2544), /positive integer/);
  assert.throws(() => parseBenchCount(null, 2544), /positive integer/);
  assert.throws(() => parseBenchCount('2545', 2544), /exceeds the 2544 blocks/);
});
