import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLD, createClock, sampleTicks, bannerVisible } from '../src/playback/timeline.js';

test('sampleTicks holds on tick 0 through the pre-snap hold', () => {
  for (const time of [0, HOLD]) {
    const s = sampleTicks(time, 150);
    assert.equal(s.i, 0);
    assert.equal(s.f, 0); // j is irrelevant at f = 0
  }
});

test('sampleTicks interpolates between ticks at 30 Hz', () => {
  const s = sampleTicks(HOLD + 1.5 / 30, 150); // 1.5 ticks in
  assert.equal(s.i, 1);
  assert.equal(s.j, 2);
  assert.ok(Math.abs(s.f - 0.5) < 1e-9);
});

test('sampleTicks clamps to the last tick', () => {
  assert.deepEqual(sampleTicks(1e6, 150), { i: 149, j: 149, f: 0 });
  assert.deepEqual(sampleTicks(HOLD + 149 / 30, 150), { i: 149, j: 149, f: 0 });
});

test('clock advances at speed and stops at the end', () => {
  const clock = createClock(31); // 1 s of play: duration HOLD + 1
  assert.ok(Math.abs(clock.duration - (HOLD + 1)) < 1e-9);
  clock.update(0.5);
  assert.ok(Math.abs(clock.time - 0.5) < 1e-9);
  clock.setSpeed(0.25);
  clock.update(1);
  assert.ok(Math.abs(clock.time - 0.75) < 1e-9);
  clock.setSpeed(1);
  clock.update(10);
  assert.equal(clock.time, clock.duration);
  assert.equal(clock.playing, false);
  assert.equal(clock.finished, true);
});

test('paused clock does not advance; seek clamps and leaves play state alone', () => {
  const clock = createClock(31);
  clock.pause();
  clock.update(1);
  assert.equal(clock.time, 0);
  clock.seek(-5);
  assert.equal(clock.time, 0);
  clock.seek(99);
  assert.equal(clock.time, clock.duration);
  assert.equal(clock.playing, false);
});

test('play at the end restarts from the top', () => {
  const clock = createClock(31);
  clock.update(10);
  clock.play();
  assert.equal(clock.time, 0);
  assert.equal(clock.playing, true);
  assert.equal(clock.finished, false);
});

test('replay restarts and plays even when paused mid-way', () => {
  const clock = createClock(31);
  clock.update(0.7);
  clock.pause();
  clock.replay();
  assert.equal(clock.time, 0);
  assert.equal(clock.playing, true);
});

test('togglePause flips and setSpeed rejects nonsense', () => {
  const clock = createClock(31);
  clock.togglePause();
  assert.equal(clock.playing, false);
  clock.togglePause();
  assert.equal(clock.playing, true);
  assert.throws(() => clock.setSpeed(0), /speed/);
  assert.throws(() => clock.setSpeed(NaN), /speed/);
});

test('banner shows from the result tick and hides again when scrubbed back', () => {
  const result = { tick: 60 };
  assert.equal(bannerVisible(HOLD + 59 / 30, 150, result), false);
  assert.equal(bannerVisible(HOLD + 60 / 30, 150, result), true);
  assert.equal(bannerVisible(HOLD + 100 / 30, 150, result), true);
  assert.equal(bannerVisible(0.2, 150, result), false);
});

test('banner shows by the final tick even if result.tick is past the recording', () => {
  assert.equal(bannerVisible(HOLD + 149 / 30, 150, { tick: 400 }), true);
});
