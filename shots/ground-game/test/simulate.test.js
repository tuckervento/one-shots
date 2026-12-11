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
