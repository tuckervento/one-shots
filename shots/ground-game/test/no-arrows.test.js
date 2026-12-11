// A play with no arrows drawn still has to work, but it shouldn't beat drawing one up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INDEX, PLAYER_COUNT, defaultRatings } from '../src/sim/contract.js';
import { runBatch } from '../src/sim/batch.js';
import { I_FORM, PRESETS, makePlay } from '../src/sim/presets.js';
import { simulate } from '../src/sim/simulate.js';

const noArrows = makePlay(I_FORM, 'HB');

test('the quarterback steps out of the way of a runner coming straight at him', () => {
  const straight = makePlay(I_FORM, 'HB', { HB: [[0, 6]] });
  for (const play of [noArrows, straight]) {
    for (let seed = 1; seed <= 50; seed++) {
      const rec = simulate({ play, ratings: defaultRatings(), seed });
      const handoff = rec.events.find((e) => e.type === 'exchange' && e.other === 'HB');
      if (!handoff) continue; // a defender got to the quarterback first
      const qbX = rec.pos[(handoff.tick * PLAYER_COUNT + INDEX.QB) * 2];
      assert.ok(Math.abs(qbX) > 0.5, `seed ${seed}: the quarterback is ${qbX.toFixed(2)} yards off the runner's line`);
    }
  }
});

test('drawing nothing is no better than the average preset', () => {
  const average = (play) => runBatch({ play, ratings: defaultRatings(), n: 200 }).avg;
  const presets = PRESETS.reduce((sum, { play }) => sum + average(play), 0) / PRESETS.length;
  const plain = average(noArrows);
  assert.ok(plain >= 2 && plain <= presets + 0.5, `no arrows averages ${plain.toFixed(1)}, presets ${presets.toFixed(1)}`);
});
