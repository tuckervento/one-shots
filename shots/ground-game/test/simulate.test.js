// One whole play at a time: what simulate() promises the board and the 3D view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INDEX, PLAYER_COUNT, STATE, defaultRatings, validateRecording } from '../src/sim/contract.js';
import { simulate } from '../src/sim/simulate.js';
import { I_FORM, PRESETS, makePlay } from '../src/sim/presets.js';

const run = (play, seed = 1, ratings = defaultRatings()) => simulate({ play, ratings, seed });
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
