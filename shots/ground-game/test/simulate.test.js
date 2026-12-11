// One whole play at a time: what simulate() promises the board and the 3D view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INDEX, PLAYER_COUNT, STATE, defaultRatings, validateRecording } from '../src/sim/contract.js';
import { simulate } from '../src/sim/simulate.js';
import { I_FORM, PRESETS, makePlay } from '../src/sim/presets.js';

// Every recording these tests look at has to satisfy the contract.
function run(play, seed = 1, ratings = defaultRatings()) {
  const rec = simulate({ play, ratings, seed });
  validateRecording(rec);
  return rec;
}
const power = PRESETS[0].play;

test('a play runs from snap to whistle: blocks, a handoff, a result', () => {
  const rec = run(power);
  validateRecording(rec);
  const types = rec.events.map((e) => e.type);
  assert.deepEqual(rec.events[0], { tick: 0, type: 'snap', who: 'C', other: 'QB' });
  assert.ok(types.includes('engage'), 'nobody blocked anybody');
  assert.deepEqual(rec.events.filter((e) => e.type === 'exchange').map((e) => [e.who, e.other]), [['QB', 'HB']]);
  assert.equal(types.at(-1), 'end');
  assert.equal(rec.holder.at(-1), INDEX.HB);
});

test('the same seed always gives the same play, and a different one usually does not', () => {
  assert.deepEqual(run(power, 7), run(power, 7));
  const results = new Set(Array.from({ length: 20 }, (_, i) => run(power, i + 1).result.yards));
  assert.ok(results.size > 3, 'twenty seeds should not all end the same way');
});

test('skipping the recording does not change what happens', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const full = run(power, seed);
    const quick = simulate({ play: power, ratings: defaultRatings(), seed, record: false });
    assert.deepEqual(quick.result, full.result);
    assert.deepEqual(quick.events, full.events);
    assert.equal(quick.pos, undefined);
  }
});

test('every preset records cleanly: valid, with blocked players always paired up', () => {
  for (const { key, play } of PRESETS) {
    for (let seed = 1; seed <= 25; seed++) {
      const rec = run(play, seed);
      for (let i = 0; i < rec.state.length; i++) {
        assert.equal(rec.state[i] === STATE.ENGAGED, rec.foe[i] !== -1, `${key} seed ${seed}: state ${rec.state[i]} with foe ${rec.foe[i]}`);
      }
    }
  }
});

test('the recording runs on past the whistle: a tackled runner stays down, a scorer keeps going', () => {
  const ends = new Set();
  for (const { play } of PRESETS) {
    for (let seed = 1; seed <= 60; seed++) {
      const rec = run(play, seed);
      const { end, tick, y, tacklerId } = rec.result;
      ends.add(end);
      assert.equal(rec.ticks, tick + 21);
      const runner = rec.holder[tick];
      const at = (t) => ({
        y: rec.pos[(t * PLAYER_COUNT + runner) * 2 + 1], down: rec.state[t * PLAYER_COUNT + runner] === STATE.DOWN, ball: rec.ball[t * 3 + 2],
      });
      if (end === 'tackle') {
        assert.ok(tacklerId);
        for (let t = tick; t < rec.ticks; t++) assert.ok(at(t).down && Math.abs(at(t).ball - 0.3) < 1e-6);
        assert.ok(Math.abs(at(rec.ticks - 1).y - y) < 1e-4, 'ends up where the ball was spotted');
      } else if (end === 'td') {
        assert.equal(tacklerId, null);
        assert.ok(at(rec.ticks - 1).y > at(tick).y + 2 && !at(rec.ticks - 1).down, 'a scorer runs on into the end zone');
      }
    }
  }
  assert.ok(ends.has('tackle') && ends.has('td'), `only saw ${[...ends].join(', ')}`);
});

test('running the wrong way cannot lose more than half the field, or leave the stadium', () => {
  const backward = makePlay(I_FORM, 'HB', { HB: [[0, -4], [3, -90]] });
  for (let seed = 1; seed <= 20; seed++) {
    const rec = run(backward, seed);
    assert.ok(rec.result.yards >= -50, `lost ${-rec.result.yards} yards`);
    assert.ok(rec.result.y >= -61, `ran to y=${rec.result.y.toFixed(1)}`);
  }
});

test('a fake only happens in the backfield', () => {
  const keeper = PRESETS.find((p) => p.key === 'keeper').play;
  let fakes = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const rec = run(keeper, seed);
    for (const e of rec.events.filter((x) => x.type === 'fake')) {
      fakes++;
      const y = rec.pos[(e.tick * PLAYER_COUNT + INDEX.QB) * 2 + 1];
      assert.ok(y < 0, `seed ${seed}: the quarterback "faked" to ${e.other} at y=${y.toFixed(1)}`);
    }
  }
  assert.ok(fakes >= 40, `the keeper should fake every time, saw ${fakes} in 40 plays`);
});

test('on Power the pulling guard usually gets to the hole before the runner', () => {
  let led = 0;
  let reached = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const rec = run(power, seed);
    const at = (tick, id) => ({ x: rec.pos[(tick * PLAYER_COUNT + INDEX[id]) * 2], y: rec.pos[(tick * PLAYER_COUNT + INDEX[id]) * 2 + 1] });
    const crossing = Array.from({ length: rec.ticks }, (_, t) => t).find((t) => at(t, 'HB').y >= -0.5);
    if (crossing === undefined) continue; // stopped in the backfield
    reached++;
    if (at(crossing, 'LG').y > -1) led++;
  }
  assert.ok(reached >= 30, `the runner only reached the line ${reached} times in 40`);
  assert.ok(led / reached > 0.6, `the guard led ${led} of ${reached}`);
});
