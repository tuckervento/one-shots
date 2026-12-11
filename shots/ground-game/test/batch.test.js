import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRatings } from '../src/sim/contract.js';
import { runBatch } from '../src/sim/batch.js';
import { PRESETS } from '../src/sim/presets.js';
import { simulate } from '../src/sim/simulate.js';

const play = PRESETS[0].play;

test('a hundred plays are quick enough to run while someone waits', () => {
  // About 100 to 250 ms alone. Best of three, because the test files all run at once.
  const times = [1, 2, 3].map(() => {
    const started = performance.now();
    runBatch({ play, ratings: defaultRatings() });
    return performance.now() - started;
  });
  assert.ok(Math.min(...times) < 700, `took ${times.map((t) => t.toFixed(0)).join(', ')} ms`);
});

test('a batch is seeds 1 to n, summarized', () => {
  const batch = runBatch({ play, ratings: defaultRatings(), n: 20 });
  const yards = Array.from({ length: 20 }, (_, i) => simulate({ play, ratings: defaultRatings(), seed: i + 1 }).result.yards);
  assert.deepEqual(batch.yards, yards);
  assert.ok(Math.abs(batch.avg - yards.reduce((a, b) => a + b) / 20) < 1e-9);
  assert.equal(batch.stuffedPct, (yards.filter((y) => y <= 0).length / 20) * 100);
  assert.equal(batch.explosivePct, (yards.filter((y) => y >= 10).length / 20) * 100);
  assert.ok(batch.se > 0 && batch.se < 5);
});
