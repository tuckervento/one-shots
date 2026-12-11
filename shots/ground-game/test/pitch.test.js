// Pitches. A visitor gets one by dragging the runner out wide or handing the job to a
// receiver, so these have to be ordinary plays and not a way to beat the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INDEX, PLAYER_COUNT, defaultRatings } from '../src/sim/contract.js';
import { runBatch } from '../src/sim/batch.js';
import { exchangeMode } from '../src/sim/exchange.js';
import { I_FORM, PRESETS, SPREAD, makePlay } from '../src/sim/presets.js';
import { simulate } from '../src/sim/simulate.js';
import { clearPath, movePlayer, setCarrier } from '../src/board/logic.js';

const ratings = defaultRatings();
const presetPlay = (key) => PRESETS.find((p) => p.key === key).play;
const power = presetPlay('power');
const spread = presetPlay('spread');

const wide = {
  'halfback dragged to x=6': movePlayer(power, 'HB', 6, -7),
  'halfback dragged to x=10': movePlayer(power, 'HB', 10, -7),
  'halfback dragged to x=-10': movePlayer(power, 'HB', -10, -7),
  'halfback dragged up close, x=10': movePlayer(power, 'HB', 10, -4),
  'halfback wide with no arrow': clearPath(movePlayer(power, 'HB', 10, -7), 'HB'),
  'spread, Z carries': setCarrier(spread, 'Z'),
  'spread, X carries': setCarrier(spread, 'X'),
  'spread, TE carries': setCarrier(spread, 'TE'),
};

for (const [name, play] of Object.entries(wide)) {
  test(`a pitch is not a cheat code: ${name}`, () => {
    assert.equal(exchangeMode(play), 'pitch');
    const { avg, explosivePct } = runBatch({ play, ratings });
    assert.ok(avg <= 10, `averages ${avg.toFixed(1)} yards, ${explosivePct}% for 10+`);
  });
}

test('a back waiting for a pitch catches it behind the line', () => {
  for (const name of ['halfback dragged to x=10', 'halfback dragged up close, x=10', 'halfback wide with no arrow']) {
    for (let seed = 1; seed <= 30; seed++) {
      const rec = simulate({ play: wide[name], ratings, seed });
      const tick = rec.holder.indexOf(INDEX.HB);
      if (tick === -1) continue; // the quarterback was tackled first
      const y = rec.pos[(tick * PLAYER_COUNT + INDEX.HB) * 2 + 1];
      assert.ok(y <= 0, `${name}, seed ${seed}: caught ${y.toFixed(1)} yards past the line`);
    }
  }
});

test('the quarterback pitches it however far away the runner is', () => {
  const play = makePlay({ ...SPREAD, X: [-24, -0.9] }, 'X');
  const { events } = simulate({ play, ratings, seed: 1 });
  assert.ok(events.some((e) => e.type === 'exchange' && e.other === 'X'), 'he never threw it');
});

test('the I-form is still a handoff', () => {
  assert.equal(exchangeMode(makePlay(I_FORM, 'HB')), 'handoff');
});
