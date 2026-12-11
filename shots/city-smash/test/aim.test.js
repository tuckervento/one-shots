import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aimDirection, aimFromCursor, aimToward, EDGE, PITCH_MAX, PITCH_MIN, YAW_MAX } from '../src/aim.js';

const W = 1280;
const H = 800;
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} vs ${b}`);

test('the window corners give the cannon its full range', () => {
  for (const [x, y, yaw, pitch] of [[0, 0, -YAW_MAX, PITCH_MAX], [W, 0, YAW_MAX, PITCH_MAX], [0, H, -YAW_MAX, PITCH_MIN], [W, H, YAW_MAX, PITCH_MIN]]) {
    const aim = aimFromCursor(x, y, W, H);
    close(aim.yaw, yaw, `yaw at (${x}, ${y})`);
    close(aim.pitch, pitch, `pitch at (${x}, ${y})`);
  }
});

test('full range is reached before the edge, and the cursor leaving the window changes nothing', () => {
  const corner = aimFromCursor(W, 0, W, H);
  assert.deepEqual(aimFromCursor(W * (1 - EDGE / 2), H * EDGE / 2, W, H), corner);
  assert.deepEqual(aimFromCursor(W + 500, -500, W, H), corner);
});

test('the middle of the window aims straight ahead and low, and higher always tilts up more', () => {
  const middle = aimFromCursor(W / 2, H / 2, W, H);
  close(middle.yaw, 0, 'yaw');
  assert.ok(middle.pitch < (PITCH_MIN + PITCH_MAX) / 2, 'low tilts get more than their share of the window');
  let previous = -Infinity;
  for (let y = H * 0.9; y >= H * 0.1; y -= 40) {
    const { pitch } = aimFromCursor(W / 2, y, W, H);
    assert.ok(pitch > previous, `pitch at y=${y}`);
    previous = pitch;
  }
});

test('aimDirection points ahead along +x, right along +z, and is a unit vector', () => {
  assert.deepEqual(aimDirection({ yaw: 0, pitch: 0 }), { x: 1, y: 0, z: 0 });
  const d = aimDirection({ yaw: 0.7, pitch: 0.4 });
  assert.ok(d.y > 0 && d.z > 0);
  close(Math.hypot(d.x, d.y, d.z), 1, 'length');
});

test('aimToward gives the angle whose direction really points at the target', () => {
  const from = { x: 0, y: 2, z: 0 };
  const to = { x: 30, y: 14, z: -18 };
  const d = aimDirection(aimToward(from, to));
  const length = Math.hypot(30, 12, 18);
  close(d.x, 30 / length, 'x');
  close(d.y, 12 / length, 'y');
  close(d.z, -18 / length, 'z');
});

test('bad input throws', () => {
  assert.throws(() => aimFromCursor(NaN, 0, W, H), /finite numbers/);
  assert.throws(() => aimFromCursor(0, 0, 0, H), /must have a size/);
  assert.throws(() => aimToward({ x: 1, y: 1, z: 1 }, { x: 1, y: 1, z: 1 }), /two different finite points/);
});
