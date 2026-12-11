import test from 'node:test';
import assert from 'node:assert/strict';
import { bannerFor, eventChip } from '../src/playback/banner.js';

const result = (over) => ({ yards: 0, end: 'tackle', tick: 10, x: 0, y: 0, tacklerId: 'MIKE', ...over });

test('gains get a plus sign, rounded', () => {
  assert.equal(bannerFor(result({ yards: 7 })).headline, '+7 yards');
  assert.equal(bannerFor(result({ yards: 6.6 })).headline, '+7 yards');
  assert.equal(bannerFor(result({ yards: 1.2 })).headline, '+1 yard');
});

test('losses use a real minus sign', () => {
  assert.equal(bannerFor(result({ yards: -3 })).headline, '−3 yards');
  assert.equal(bannerFor(result({ yards: -1.2 })).headline, '−1 yard');
});

test('no gain, and never "-0"', () => {
  assert.equal(bannerFor(result({ yards: 0 })).headline, 'No gain');
  assert.equal(bannerFor(result({ yards: -0.4 })).headline, 'No gain');
  assert.equal(bannerFor(result({ yards: 0.49 })).headline, 'No gain');
  assert.ok(!bannerFor(result({ yards: -0.4 })).headline.includes('-'));
});

test('touchdown keeps the yardage in the detail', () => {
  const b = bannerFor(result({ yards: 49.7, end: 'td', tacklerId: null }));
  assert.equal(b.headline, 'Touchdown!');
  assert.match(b.detail, /\+50 yards/);
  assert.equal(b.tone, 'good');
});

test('out of bounds is noted', () => {
  const b = bannerFor(result({ yards: 12, end: 'oob', tacklerId: null }));
  assert.equal(b.headline, '+12 yards');
  assert.match(b.detail, /out of bounds/i);
});

test('tackle names the tackler; stopped and time are worded', () => {
  assert.match(bannerFor(result({ yards: 4 })).detail, /the middle linebacker/);
  assert.match(bannerFor(result({ yards: 0, end: 'stopped', tacklerId: null })).detail, /stopped/i);
  assert.match(bannerFor(result({ yards: 3, end: 'time', tacklerId: null })).detail, /time/i);
});

test('tone: good for 4+, bad for losses, neutral between', () => {
  assert.equal(bannerFor(result({ yards: 8 })).tone, 'good');
  assert.equal(bannerFor(result({ yards: 2 })).tone, 'neutral');
  assert.equal(bannerFor(result({ yards: -2 })).tone, 'bad');
});

test('event chip: the latest labelled event within the last second, scrub-safe', () => {
  const events = [
    { tick: 0, type: 'snap', who: 'C' },
    { tick: 20, type: 'engage', who: 'LT', other: 'DE1' },
    { tick: 27, type: 'exchange', who: 'QB', other: 'HB' },
    { tick: 78, type: 'broken', who: 'HB', other: 'WILL' },
  ];
  assert.equal(eventChip(events, 5).label, 'Snap');
  assert.equal(eventChip(events, 28).label, 'Exchange');
  assert.equal(eventChip(events, 60), null);
  assert.equal(eventChip(events, 80).label, 'Broken tackle!');
  assert.equal(eventChip(events, 80).age, 2 / 30);
  assert.equal(eventChip(events, 56).label, 'Exchange', 'still up 29 ticks later');
  assert.equal(eventChip(events, 57), null, 'gone after a full second');
});

test('blocks coming apart are not called out: a long run has a dozen, mostly far from the ball', () => {
  const events = [
    { tick: 10, type: 'broken', who: 'HB', other: 'WILL' },
    { tick: 20, type: 'shed', who: 'DE1', other: 'LT' },
  ];
  assert.equal(eventChip(events, 22).label, 'Broken tackle!', 'and they do not cut short one that matters');
  assert.equal(eventChip(events, 45), null);
});

test('unknown end fails loudly', () => {
  assert.throws(() => bannerFor(result({ end: 'fumble' })), /fumble/);
});
