import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScore } from '../src/score.js';

const blocks = [{ id: 0, x: 2, y: 0, z: -3 }, { id: 1, x: 5, y: 1, z: 0 }];
// Home center of block 0 is (2.5, 0.5, -2.5).
const at = (x, y, z) => ({ position: { x, y, z } });

test('moved 0.4 from home is not counted', () => {
  const score = createScore(blocks);
  score.track([0]);
  assert.equal(score.update(() => at(2.9, 0.5, -2.5)), 0);
});

test('moved 0.6 from home is counted', () => {
  const score = createScore(blocks);
  score.track([0]);
  assert.equal(score.update(() => at(3.1, 0.5, -2.5)), 1);
  assert.equal(score.pendingCount(), 0);
});

test('counted only once, even after moving back home or being tracked again', () => {
  const score = createScore(blocks);
  score.track([0]);
  score.update(() => at(3.1, 0.5, -2.5));
  score.track([0]);
  assert.equal(score.pendingCount(), 0);
  assert.equal(score.update(() => at(2.5, 0.5, -2.5)), 1);
  assert.equal(score.update(() => at(3.1, 0.5, -2.5)), 1);
});

test('released but not moved is not counted, and is still watched', () => {
  const score = createScore(blocks);
  score.track([0, 1]);
  assert.equal(score.update((id) => at(blocks[id].x + 0.5, blocks[id].y + 0.5, blocks[id].z + 0.5)), 0);
  assert.equal(score.pendingCount(), 2);
});

test('only tracked ids are read, and an unknown id throws', () => {
  const score = createScore(blocks);
  score.track([1]);
  const read = [];
  score.update((id) => { read.push(id); return at(0, 0, 0); });
  assert.deepEqual(read, [1]);
  assert.throws(() => score.track([2]), /unknown block id 2/);
});

test('reset returns the score to 0 and stops watching', () => {
  const score = createScore(blocks);
  score.track([0, 1]);
  score.update((id) => (id === 0 ? at(3.1, 0.5, -2.5) : at(5.5, 1.5, 0.5)));
  assert.equal(score.value(), 1);
  score.reset();
  assert.equal(score.value(), 0);
  assert.equal(score.pendingCount(), 0);
  score.track([0]);
  assert.equal(score.update(() => at(3.1, 0.5, -2.5)), 1);
});
