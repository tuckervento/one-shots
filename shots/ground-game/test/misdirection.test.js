// Misdirection has to work, and has to work fairly: the defense can be fooled because it
// only knows what it has seen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HZ, INDEX, PLAYER_COUNT, defaultRatings, validateRecording } from '../src/sim/contract.js';
import { runBatch } from '../src/sim/batch.js';
import { PRESETS, makePlay, I_FORM } from '../src/sim/presets.js';
import { simulate } from '../src/sim/simulate.js';

function run(play, seed) {
  const rec = simulate({ play, ratings, seed });
  validateRecording(rec);
  return rec;
}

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
    const rec = run(play, seed);
    const tick = Math.min(rec.ticks - 1, Math.round(1.2 * HZ));
    sum += (at(rec, tick, 'SAM').x + at(rec, tick, 'MIKE').x + at(rec, tick, 'WILL').x) / 3;
  }
  return sum / 100;
}

test('the defense cannot tell who the ball is meant for until it sees him catch it', () => {
  // Two plays that look identical until the catch: everyone backs away from the line, so
  // there's no contact, and the pitch goes to one sideline or the other.
  const spots = {
    C: [0, -4], LG: [-2, -4], RG: [2, -4], LT: [-4, -4], RT: [4, -4], TE: [6, -4],
    X: [-16, -4], Z: [16, -4], QB: [0, -6], FB: [-3, -8], HB: [3, -8],
  };
  const backward = Object.fromEntries(Object.entries(spots).map(([id, [x]]) => [id, [[x, -25]]]));
  const last = (rec) => rec.holder.findIndex((h) => h === INDEX.X || h === INDEX.Z);
  let reacted = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const left = run(makePlay(spots, 'X', backward), seed);
    const right = run(makePlay(spots, 'Z', backward), seed);
    const caught = last(left);
    assert.equal(caught, last(right));
    assert.ok(caught > 1.5 * HZ, `the catch came too soon (tick ${caught}) to prove anything`);
    const where = (rec, tick) => Array.from(rec.pos.slice((tick * PLAYER_COUNT + 11) * 2, (tick + 1) * PLAYER_COUNT * 2));
    for (let tick = 0; tick <= caught + 2; tick++) { // nobody reacts in under a tenth of a second
      assert.deepEqual(where(left, tick), where(right, tick), `seed ${seed}: the defense knew ${caught - tick} ticks before the catch`);
    }
    if (JSON.stringify(where(left, caught + 25)) !== JSON.stringify(where(right, caught + 25))) reacted++;
  }
  assert.equal(reacted, 20, 'and they should react once they have seen it');
});

// "Without fakes" means the same arrows moved wide of the quarterback. Clearing them instead
// would turn both backs into lead blockers, which is a different play.
test('faking the handoff is worth at least 2 yards to a quarterback keeper', () => {
  const keeper = presetPlay('keeper');
  const withoutFakes = structuredClone(keeper);
  for (const p of withoutFakes.players) {
    if (p.id === 'HB' || p.id === 'FB') for (const point of p.path) point.x += 2.5;
  }
  const faked = runBatch({ play: keeper, ratings }).avg;
  const plain = runBatch({ play: withoutFakes, ratings }).avg;
  assert.ok(faked - plain >= 2, `with fakes ${faked.toFixed(1)}, without ${plain.toFixed(1)}`);
});

// The design doc words this as "Power against Counter", which assumes both run the same way.
// This Counter fakes right, like Power, and runs left, so its linebackers *should* look like
// Power's. The fair comparison is an honest run to the left: Power's arrows, mirrored.
test('a counter leaves the linebackers well away from where an honest run to that side would put them', () => {
  const mirrored = (id) => presetPlay('power').players[INDEX[id]].path.map(({ x, y }) => [-x, y]);
  const honest = linebackerX(makePlay(I_FORM, 'HB', { HB: mirrored('HB'), RG: mirrored('LG') }));
  const counter = linebackerX(presetPlay('counter'));
  assert.ok(counter - honest >= 1.5, `honest run ${honest.toFixed(2)}, counter ${counter.toFixed(2)}: wanted 1.5 yards further right`);
});
