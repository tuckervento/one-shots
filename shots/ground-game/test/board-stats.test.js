import test from 'node:test';
import assert from 'node:assert/strict';
import { binYards, BIN_WIDTH } from '../src/board/histogram.js';
import { yardsText, yardsShort, signedTenth, avgChangeText, pctText, resultSentence } from '../src/board/wording.js';

test('binYards counts every run exactly once, with tails for the extremes', () => {
  const yards = [-12, -3.5, -0.4, 0, 0.2, 1.9, 4, 4.5, 11, 23, 49.9];
  const bins = binYards(yards);
  assert.equal(bins.reduce((n, b) => n + b.count, 0), yards.length);
  assert.equal(bins[0].count, 1); // only -12 is below -4
});

test('bins are 2 yards wide in the middle, with open tails at both ends', () => {
  const bins = binYards([]);
  assert.equal(BIN_WIDTH, 2);
  assert.equal(bins[0].lo, -Infinity);
  assert.equal(bins.at(-1).hi, Infinity);
  const middle = bins.slice(1, -1);
  for (const b of middle) assert.equal(b.hi - b.lo, BIN_WIDTH);
  for (let i = 1; i < bins.length; i++) assert.equal(bins[i].lo, bins[i - 1].hi);
});

test('a run lands in the bin whose lo <= yards < hi', () => {
  const bins = binYards([0, 2, 7.99, -4, 20, 50]);
  const where = (y) => bins.findIndex((b) => b.count > 0 && y >= b.lo && y < b.hi);
  for (const y of [0, 2, 7.99, -4, 20, 50]) assert.notEqual(where(y), -1, `yards ${y}`);
  assert.equal(bins.find((b) => b.lo === 0).count, 1);
  assert.equal(bins.find((b) => b.lo === 2).count, 1);
  assert.equal(bins.find((b) => b.lo === 6).count, 1);
});

test('binYards rejects non-numbers loudly', () => {
  assert.throws(() => binYards([1, NaN]), /NaN/);
});

test('yardsText rounds, signs, and never shows -0', () => {
  assert.equal(yardsText(7.2), '+7 yards');
  assert.equal(yardsText(1), '+1 yard');
  assert.equal(yardsText(-1), '−1 yard');
  assert.equal(yardsText(-3.4), '−3 yards');
  assert.equal(yardsText(0), 'No gain');
  assert.equal(yardsText(-0.3), 'No gain');
  assert.equal(yardsText(0.4), 'No gain');
  assert.equal(yardsText(49.6), '+50 yards');
});

test('yardsShort is the bare signed number', () => {
  assert.equal(yardsShort(-0.2), '0');
  assert.equal(yardsShort(6.6), '+7');
  assert.equal(yardsShort(-2.5), '−3');
});

test('signedTenth shows one decimal and never -0.0', () => {
  assert.equal(signedTenth(4.46), '+4.5');
  assert.equal(signedTenth(-0.04), '0.0');
  assert.equal(signedTenth(-1.25), '−1.3');
});

test('avgChangeText compares to the previous batch', () => {
  assert.equal(avgChangeText(5.5, null), null);
  assert.equal(avgChangeText(5.5, 5.0), '+0.5');
  assert.equal(avgChangeText(4.0, 5.0), '−1.0');
  assert.equal(avgChangeText(5.01, 5.0), '0.0');
});

test('pctText is a whole percent with no -0', () => {
  assert.equal(pctText(12.4), '12%');
  assert.equal(pctText(-0.2), '0%');
  assert.equal(pctText(0), '0%');
});

test('resultSentence says how the play ended', () => {
  assert.equal(resultSentence({ yards: 50, end: 'td', tacklerId: null }), 'Touchdown!');
  assert.equal(resultSentence({ yards: 3, end: 'tackle', tacklerId: 'MIKE' }), 'Tackled by the middle linebacker');
  assert.equal(resultSentence({ yards: 8, end: 'oob', tacklerId: null }), 'Pushed out of bounds');
  assert.equal(resultSentence({ yards: 0, end: 'stopped', tacklerId: null }), 'Stopped in a pile');
  assert.equal(resultSentence({ yards: 9, end: 'time', tacklerId: null }), 'Time ran out');
  assert.throws(() => resultSentence({ yards: 1, end: 'wat', tacklerId: null }), /wat/);
});
