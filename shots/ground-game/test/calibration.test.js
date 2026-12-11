// Does it play like football? The bands come from the design doc's Appendix C, measured on
// seeds 1-100, which is what the "run it 100 times" button uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRatings } from '../src/sim/contract.js';
import { runBatch } from '../src/sim/batch.js';
import { PRESETS } from '../src/sim/presets.js';

const presetPlay = (key) => PRESETS.find((p) => p.key === key).play;
const touchdownPct = (batch) => batch.yards.filter((y) => y >= 50).length * (100 / batch.yards.length);

function runWith(key, team, field, value) {
  const ratings = defaultRatings();
  if (team) ratings[team][field] = value;
  return runBatch({ play: presetPlay(key), ratings });
}

test('every preset gains a believable amount, and they average 3.5 to 6 yards between them', () => {
  const averages = PRESETS.map(({ key }) => [key, runWith(key).avg]);
  for (const [key, avg] of averages) assert.ok(avg >= 2 && avg <= 8, `${key} averages ${avg.toFixed(1)}, wanted 2 to 8`);
  const mean = averages.reduce((sum, [, avg]) => sum + avg, 0) / averages.length;
  assert.ok(mean >= 3.5 && mean <= 6, `presets average ${mean.toFixed(2)}, wanted 3.5 to 6`);
});

for (const key of ['power', 'dive']) {
  for (const team of ['offense', 'defense']) {
    test(`${key}: ${team} strength matters, but never by more than 5 yards a step`, () => {
      const averages = [0, 50, 100].map((value) => runWith(key, team, 'strength', value).avg);
      const sign = team === 'offense' ? 1 : -1;
      for (let i = 1; i < averages.length; i++) {
        const step = sign * (averages[i] - averages[i - 1]);
        assert.ok(step >= 0.5 && step <= 5, `${averages.map((a) => a.toFixed(1)).join(' -> ')}: each step should help ${team} by 0.5 to 5 yards`);
      }
    });
  }
}

test('a bigger offense gains more up the middle and less around the edge', () => {
  const change = (key) => runWith(key, 'offense', 'size', 100).avg - runWith(key, 'offense', 'size', 0).avg;
  assert.ok(change('dive') > 0, `dive should gain from size, changed ${change('dive').toFixed(1)}`);
  assert.ok(change('sweep') < 0, `sweep should lose from size, changed ${change('sweep').toFixed(1)}`);
});

for (const { key } of PRESETS) {
  test(`${key}: some runs get stuffed, some break free, few go all the way`, () => {
    const batch = runWith(key);
    assert.ok(batch.stuffedPct < 25, `stuffed ${batch.stuffedPct}%, wanted under 25`);
    assert.ok(batch.explosivePct >= 3 && batch.explosivePct <= 20, `10+ yards ${batch.explosivePct}%, wanted 3 to 20`);
    assert.ok(touchdownPct(batch) < batch.explosivePct / 2, `${touchdownPct(batch)}% touchdowns out of ${batch.explosivePct}% long runs, wanted under half`);
  });
}
