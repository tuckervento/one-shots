import test from 'node:test';
import assert from 'node:assert/strict';
import { formationWarnings } from '../src/sim/legality.js';
import { HEAVY, I_FORM, PRESETS, SPREAD, makePlay } from '../src/sim/presets.js';

test('every stock formation and preset is legal', () => {
  for (const formation of [I_FORM, SPREAD, HEAVY]) assert.deepEqual(formationWarnings(makePlay(formation, 'HB').players), []);
  for (const preset of PRESETS) assert.deepEqual(formationWarnings(preset.play.players), [], preset.key);
});

test('fewer than seven on the line is flagged with the count', () => {
  const { players } = makePlay({ ...I_FORM, X: [-16, -3], TE: [4.2, -3] }, 'HB');
  assert.equal(formationWarnings(players).length, 1);
  assert.match(formationWarnings(players)[0], /only 5 on the line/);
});
