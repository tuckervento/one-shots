// Misdirection has to work, and has to work fairly: the defense can be fooled because it
// only knows what it has seen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HZ, INDEX, PLAYER_COUNT, defaultRatings } from '../src/sim/contract.js';
import { runBatch } from '../src/sim/batch.js';
import { PRESETS, makePlay, I_FORM } from '../src/sim/presets.js';
import { simulate } from '../src/sim/simulate.js';

const ratings = defaultRatings();
const presetPlay = (key) => PRESETS.find((p) => p.key === key).play;
const at = (rec, tick, id) => {
  const i = (tick * PLAYER_COUNT + INDEX[id]) * 2;
  return { x: rec.pos[i], y: rec.pos[i + 1] };
};

/** Where the linebackers are, on average, 1.2 seconds in. */
function linebackerX(play) {
  let sum = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const rec = simulate({ play, ratings, seed });
    const tick = Math.min(rec.ticks - 1, Math.round(1.2 * HZ));
    sum += (at(rec, tick, 'SAM').x + at(rec, tick, 'MIKE').x + at(rec, tick, 'WILL').x) / 3;
  }
  return sum / 100;
}

// The design doc words this as "Power against Counter", which assumes both run the same way.
// This Counter fakes right, like Power, and runs left, so its linebackers *should* look like
// Power's. The fair comparison is an honest run to the left: Power's arrows, mirrored.
test('a counter leaves the linebackers well away from where an honest run to that side would put them', () => {
  const mirrored = (id) => presetPlay('power').players[INDEX[id]].path.map(({ x, y }) => [-x, y]);
  const honest = linebackerX(makePlay(I_FORM, 'HB', { HB: mirrored('HB'), RG: mirrored('LG') }));
  const counter = linebackerX(presetPlay('counter'));
  assert.ok(counter - honest >= 1.5, `honest run ${honest.toFixed(2)}, counter ${counter.toFixed(2)}: wanted 1.5 yards further right`);
});
