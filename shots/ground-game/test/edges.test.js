// Small things a visitor can trip over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { movePlayer, simplifyPath } from '../src/board/logic.js';
import { binYards } from '../src/board/histogram.js';
import { PRESETS } from '../src/sim/presets.js';
import { yardsGained } from '../src/sim/simulate.js';

test('a player can be kept inside the part of the field on screen, so he is never lost', () => {
  const play = movePlayer(PRESETS[0].play, 'HB', 40, -40, { x: 18, y: -12 });
  const { x, y } = play.players.find((p) => p.id === 'HB');
  assert.deepEqual([x, y], [18, -12]);
});

test('only a touchdown gains the full 50', () => {
  assert.equal(yardsGained('td', 50), 50);
  assert.equal(yardsGained('tackle', 49.8), 49, 'tackled at the one-foot line');
  assert.equal(yardsGained('tackle', 6.6), 7);
  assert.ok(Object.is(yardsGained('tackle', -0.3), 0), 'never -0');
});

test('every histogram bar says what is in it', () => {
  const label = (yards) => binYards([yards]).find((b) => b.count === 1).label;
  assert.equal(label(-5), '−5 or less');
  assert.equal(label(-4), '−4 to −3');
  assert.equal(label(20), '+20 or more');
});

test('an arrow that goes out and comes back keeps its turn', () => {
  const start = { x: 0, y: -7 };
  const out = Array.from({ length: 20 }, (_, i) => ({ x: i * 0.5, y: -7 })); // right 9.5 yards...
  const back = Array.from({ length: 10 }, (_, i) => ({ x: 9.5 - i * 0.5, y: -7 })); // ...and partway back
  const path = simplifyPath([...out, ...back], start);
  assert.ok(Math.max(...path.map((p) => p.x)) > 9, `furthest point kept is x=${Math.max(...path.map((p) => p.x))}`);
});
