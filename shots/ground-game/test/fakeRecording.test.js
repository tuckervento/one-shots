import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRecording } from '../src/sim/contract.js';
import { makeFakeRecording } from './fixtures/fakeRecording.js';

test('the fake recording satisfies the recording contract', () => {
  assert.doesNotThrow(() => validateRecording(makeFakeRecording()));
});

test('validateRecording catches a wrong length, a NaN and a bad event', () => {
  const short = makeFakeRecording();
  short.holder = short.holder.slice(1);
  assert.throws(() => validateRecording(short), /holder/);

  const nan = makeFakeRecording();
  nan.pos[10] = NaN;
  assert.throws(() => validateRecording(nan), /pos\[10\]/);

  const late = makeFakeRecording();
  late.events.push({ tick: 99999, type: 'end', who: 'HB' });
  assert.throws(() => validateRecording(late), /end event/);
});
