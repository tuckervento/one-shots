import test from 'node:test';
import assert from 'node:assert/strict';
import { HZ, INDEX, PLAYER_COUNT } from '../src/sim/contract.js';
import { makeFakeRecording } from './fixtures/fakeRecording.js';
import { computeFocus } from '../src/playback/motion.js';
import { CAMERAS, createRig } from '../src/playback/camera.js';

const rec = makeFakeRecording();
const focus = computeFocus(rec.holder);

// The focus player's world state at a tick, as the rig wants it.
function focusAt(t) {
  const i = focus[t];
  const k = (t * PLAYER_COUNT + i) * 2;
  const a = Math.max(0, t - 3);
  const b = Math.min(rec.ticks - 1, t + 3);
  const s = (b - a) / HZ;
  return {
    x: rec.pos[k],
    y: rec.pos[k + 1],
    vx: (rec.pos[(b * PLAYER_COUNT + i) * 2] - rec.pos[(a * PLAYER_COUNT + i) * 2]) / s,
    vy: (rec.pos[(b * PLAYER_COUNT + i) * 2 + 1] - rec.pos[(a * PLAYER_COUNT + i) * 2 + 1]) / s,
  };
}

function fly(mode, fps = 60) {
  const rig = createRig();
  const shots = [];
  for (let step = 0; step <= (rec.ticks - 1) * (fps / HZ); step++) {
    const t = Math.min(rec.ticks - 1, Math.round((step / fps) * HZ));
    shots.push({ t, ...rig.update(mode, focusAt(t), 1 / fps, step === 0) });
  }
  return shots;
}

test('the first frame is placed exactly (snap), not eased in from the origin', () => {
  const first = fly('behind')[0];
  const f = focusAt(0);
  assert.ok(Math.abs(first.pos[0] - f.x) < 1.5);
  assert.ok(first.pos[2] > -f.y, 'camera is behind (upfield-negative z) of the QB');
});

test('behind: always above the players, 4 to 12 yards back, never whips', () => {
  const shots = fly('behind');
  let worstTurn = 0;
  let last = null;
  for (const s of shots) {
    const f = focusAt(s.t);
    assert.ok(s.pos[1] >= 3, `camera height ${s.pos[1]}`); // players are about 2.3 yd tall at most
    const back = Math.hypot(s.pos[0] - f.x, s.pos[2] + f.y);
    assert.ok(back > 4 && back < 12, `distance ${back} at tick ${s.t}`);
    const yaw = Math.atan2(s.look[0] - s.pos[0], -(s.look[2] - s.pos[2]));
    if (last !== null) worstTurn = Math.max(worstTurn, Math.abs(yaw - last));
    last = yaw;
  }
  assert.ok(worstTurn < 0.05, `largest per-frame yaw change ${worstTurn} rad`); // 3 rad/s at 60 fps
});

test('behind, before the snap: high and wide enough to take in the formation, then glides into the chase', () => {
  const rig = createRig();
  const f = focusAt(0);
  const hold = rig.update('behind', f, 1 / 60, true, true);
  const back = Math.hypot(hold.pos[0] - f.x, hold.pos[2] + f.y);
  assert.ok(back >= 12 && hold.pos[1] >= 6, `formation view ${back} yd back at height ${hold.pos[1]}`);
  let prev = hold.pos;
  let worstStep = 0;
  let last;
  for (let n = 0; n < 120; n++) {
    last = rig.update('behind', f, 1 / 60, false, false);
    worstStep = Math.max(worstStep, Math.hypot(...last.pos.map((v, k) => v - prev[k])));
    prev = last.pos;
  }
  assert.ok(worstStep < 0.4, `largest one-frame move ${worstStep}`);
  assert.ok(Math.hypot(last.pos[0] - f.x, last.pos[2] + f.y) < 9 && last.pos[1] < 5, 'settled into the chase view');
});

test('behind stays inside the stadium', () => {
  for (const s of fly('behind')) {
    assert.ok(Math.abs(s.pos[0]) <= 33 && s.pos[2] > -70 && s.pos[2] < 68);
  }
});

test('sideline: stays at the sideline, tracks the play upfield', () => {
  const shots = fly('sideline');
  for (const s of shots) assert.ok(Math.abs(Math.abs(s.pos[0]) - 30) < 0.01);
  assert.ok(shots.at(-1).pos[2] < shots[0].pos[2] - 8, 'camera moved downfield (more negative z)');
});

test('overhead: high up, looking down', () => {
  for (const s of fly('overhead')) {
    assert.ok(s.pos[1] > 30);
    assert.ok(s.look[1] < 2);
  }
});

test('switching mode glides rather than jumping', () => {
  const rig = createRig();
  const f = focusAt(60);
  rig.update('behind', f, 1 / 60, true);
  let prev = rig.update('behind', f, 1 / 60, false).pos;
  let worstStep = 0;
  for (let i = 0; i < 90; i++) {
    const next = rig.update('overhead', f, 1 / 60, false).pos;
    worstStep = Math.max(worstStep, Math.hypot(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]));
    prev = next;
  }
  assert.ok(worstStep < 3, `largest one-frame move ${worstStep}`);
  assert.ok(prev[1] > 30, 'arrived overhead');
});

test('unknown mode fails loudly', () => {
  assert.throws(() => createRig().update('chopper', focusAt(0), 0.016, true), /chopper/);
  assert.deepEqual(CAMERAS, ['behind', 'sideline', 'overhead']);
  assert.ok(INDEX.QB >= 0);
});
