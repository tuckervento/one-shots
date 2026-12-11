// The defense decides from what it can see, a beat late, and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INDEX, defaultRatings } from '../src/sim/contract.js';
import { createMind, defenderIntent, selfView, takeSnapshot } from '../src/sim/defense.js';
import { I_FORM, makePlay } from '../src/sim/presets.js';
import { createWorld } from '../src/sim/world.js';

// What a defender sees `age` seconds ago: the I-form standing still, plus any changes.
function look({ holder = 'QB', time = 1, age = 0, moved = {} } = {}) {
  const offense = makePlay(I_FORM, 'HB').players.map(({ id, x, y }) => ({ x, y, vx: 0, vy: 0, ...moved[id] }));
  return { offense, holder: holder === null ? -1 : INDEX[holder], thrownTo: -1, time, age };
}

function defender(id, x, y, rand = () => 0.99) {
  const role = { D: 'DL', W: 'LB', M: 'LB', S: 'S', F: 'S', C: 'CB' }[id[0]];
  return { id, role, x, y, vx: 0, vy: 0, speed: 8, accel: 8, home: { x, y }, rand, mind: createMind() };
}

test('a defender is handed only positions, velocities and the visible ball: never the arrows or the carrier', () => {
  assert.equal(defenderIntent.length, 2, 'defenderIntent takes the defender and a snapshot, nothing more');
  const players = makePlay(I_FORM, 'HB', { HB: [[3, 1]] }).players.map((p) => ({ ...p, vx: 0, vy: 0, target: 5, leg: 0 }));
  const snapshot = takeSnapshot(players, INDEX.QB, 0.5);
  assert.deepEqual(Object.keys(snapshot).sort(), ['holder', 'offense', 'thrownTo', 'time']);
  assert.equal(snapshot.holder, INDEX.QB);
  for (const seen of snapshot.offense) assert.deepEqual(Object.keys(seen).sort(), ['vx', 'vy', 'x', 'y']);
});

test('what a defender is handed about himself leads nowhere near the play', () => {
  const w = createWorld(makePlay(I_FORM, 'HB', { HB: [[3, 1]], LG: [[2, 2]] }), defaultRatings(), 1);
  const guard = w.players[INDEX.LG];
  const tackle = w.players[INDEX.DT1];
  tackle.block = guard.block = { defender: tackle, blockers: [guard] }; // a man who's being blocked by a man with an arrow
  const reachable = new Set();
  const walk = (value) => {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, child] of Object.entries(value)) {
      reachable.add(key);
      walk(child);
    }
  };
  walk(selfView(tackle));
  for (const secret of ['path', 'target', 'block', 'blockers', 'mesh', 'leads', 'players']) {
    assert.ok(!reachable.has(secret), `a defender can reach "${secret}"`);
  }
});

test('with nothing moving, the second level waits', () => {
  for (const d of [defender('MIKE', 0.8, 4.4), defender('FS', -2.5, 11), defender('CB1', -16, 6)]) {
    const want = defenderIntent(d, look());
    assert.ok(Math.hypot(want.x, want.y) < 1e-9, `${d.id} should hold, wants ${want.x}, ${want.y}`);
  }
});

test('linebackers flow with the backs before anyone has the ball, and fill when one runs at them', () => {
  const sideways = { HB: { vx: -6 }, FB: { vx: -5 } };
  const flowing = defenderIntent(defender('MIKE', 0.8, 4.4), look({ moved: sideways }));
  assert.ok(flowing.x < -2 && Math.abs(flowing.y) < 1e-9, `should slide left, wants ${flowing.x}, ${flowing.y}`);
  const filling = defenderIntent(defender('MIKE', 0.8, 4.4), look({ moved: { FB: { vy: 6 } } }));
  assert.ok(filling.y < -2, `should come downhill, wants ${filling.x}, ${filling.y}`);
});

test('a corner with nobody to cover comes up to help against the run; one with a receiver stays with him', () => {
  const downhill = { HB: { vy: 6 } };
  const free = defenderIntent(defender('CB2', 9, 6), look({ moved: downhill }));
  assert.ok(free.y < -1, `should step up, wants ${free.y}`);
  const covering = defenderIntent(defender('CB2', 13, 6), look({ moved: downhill }));
  assert.ok(Math.abs(covering.y) < 1e-9, `should stay with Z, wants ${covering.y}`);
});

test('a quarterback standing with the ball is not chased, and one running with it is', () => {
  const still = defender('MIKE', 0.8, 4.4);
  defenderIntent(still, look());
  assert.equal(still.mind.runner, -1);
  const running = defender('MIKE', 0.8, 4.4);
  defenderIntent(running, look({ moved: { QB: { vx: -6 } } }));
  assert.equal(running.mind.runner, INDEX.QB);
});

test('a quarterback moving with the ball and no back left to give it to must be keeping it', () => {
  const gone = { QB: { x: -3, y: -3.5, vx: -3 }, HB: { x: 2, y: 1 }, FB: { x: 3, y: 2 } };
  const d = defender('MIKE', 0.8, 4.4);
  defenderIntent(d, look({ moved: gone }));
  assert.equal(d.mind.runner, INDEX.QB);
  const coming = defender('MIKE', 0.8, 4.4);
  defenderIntent(coming, look({ moved: { ...gone, HB: { x: -1, y: -6, vx: -5, vy: 5 } } }));
  assert.equal(coming.mind.runner, -1, 'a back is running to him: he might still hand it off');
  const leading = defender('MIKE', 0.8, 4.4);
  defenderIntent(leading, look({ moved: { ...gone, HB: { x: -5, y: -3, vx: -6 } } }));
  assert.equal(leading.mind.runner, INDEX.QB, 'a back running ahead of him is a lead blocker');
});

test('a chaser aims where the runner will be, allowing for how old his view is', () => {
  const run = { HB: { x: 0, y: 6, vx: 8, vy: 0 } };
  const fresh = defenderIntent(defender('WILL', 0, 12), look({ holder: 'HB', moved: run }));
  assert.ok(fresh.x > 3, `should lead a runner going right, wants ${fresh.x}`);
  const stale = defenderIntent(defender('WILL', 0, 12), look({ holder: 'HB', moved: run, age: 0.35 }));
  assert.ok(stale.x > fresh.x, 'an older view means the runner has gone further');
});

test('a deep safety keeps a cushion until the runner is close', () => {
  const facing = (gap) => defenderIntent(defender('FS', 0, 10), look({ holder: 'HB', moved: { HB: { x: 0, y: 10 - gap, vx: 0, vy: 2 } } }));
  assert.ok(facing(5).y > -5.5, `5 yards off, should be slowing down to keep his cushion, wants ${facing(5).y}`);
  assert.ok(facing(4).y < -7.5, `4 yards off, should attack, wants ${facing(4).y}`);
});

test('a chaser allows for the time it takes to turn and get up to speed', () => {
  const run = { HB: { x: -5, y: 4, vx: 0, vy: 8 } };
  const standing = defender('WILL', 0, 9);
  const moving = { ...defender('WILL', 0, 9), vx: -7, mind: createMind() };
  const angle = (d) => { const v = defenderIntent(d, look({ holder: 'HB', moved: run })); return Math.atan2(v.y, -v.x); };
  assert.ok(angle(standing) > angle(moving) + 0.2, `a standing start needs a deeper angle: ${angle(standing)} against ${angle(moving)}`);
});

test('a deep safety does not charge at a runner coming through the line at full speed', () => {
  const breakaway = look({ holder: 'HB', moved: { HB: { x: -2.1, y: 0.1, vx: -4.5, vy: 7.5 } } });
  const want = defenderIntent(defender('FS', 0.3, 9), breakaway);
  assert.ok(want.y > -2, `he should hold his depth, or he can't turn around in time, wants ${want.y}`);
  assert.ok(want.x < -5, `and get across in front of him, wants ${want.x}`);
});

test('a fake fools a defender for a while, unless he guesses right or sees the real runner up close', () => {
  const fake = { HB: { x: 0.5, y: -2.5, vx: 2, vy: 6 }, QB: { vx: 0, vy: 0 } };
  const sucker = defender('MIKE', 0.8, 4.4, () => 0.3);
  defenderIntent(sucker, look({ time: 1, moved: fake }));
  assert.equal(sucker.mind.runner, INDEX.HB, 'should bite on the fake');
  defenderIntent(sucker, look({ time: 2.5, moved: { QB: { vx: -6 } } }));
  assert.equal(sucker.mind.runner, -1, 'having chased the wrong man, he has to find the ball again');
  assert.equal(sucker.mind.alert, false, "at his normal reaction time");
  defenderIntent(sucker, look({ time: 2.6, moved: { QB: { vx: -6 } } }));
  assert.equal(sucker.mind.runner, INDEX.QB, 'should work it out in the end');

  const wise = defender('MIKE', 0.8, 4.4, () => 0.9);
  defenderIntent(wise, look({ time: 1, moved: fake }));
  assert.equal(wise.mind.runner, -1);

  const close = defender('DT1', -0.4, -0.5, () => 0.3); // a yard from the quarterback
  defenderIntent(close, look({ time: 1, moved: fake }));
  assert.equal(close.mind.runner, -1);
});
