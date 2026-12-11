import test from 'node:test';
import assert from 'node:assert/strict';
import {
  OFFENSE_IDS, DEFENSE_IDS, PLAYER_IDS, INDEX, defaultRatings, ratingFor, validatePlay, validateRatings,
} from '../src/sim/contract.js';

// A legal, boring play: everyone in a row behind the line.
function basicPlay() {
  return {
    carrier: 'HB',
    players: OFFENSE_IDS.map((id, i) => ({ id, x: i * 2 - 10, y: -1, path: [] })),
  };
}

test('the 22 players are indexed offense first, then defense', () => {
  assert.equal(OFFENSE_IDS.length, 11);
  assert.equal(DEFENSE_IDS.length, 11);
  assert.deepEqual(PLAYER_IDS, [...OFFENSE_IDS, ...DEFENSE_IDS]);
  assert.equal(INDEX.C, 0);
  assert.equal(INDEX.DE1, 11);
  assert.equal(INDEX.CB2, 21);
});

test('ratingFor uses the team rating, and an override replaces only the field it sets', () => {
  const ratings = defaultRatings();
  ratings.offense.size = 70;
  ratings.defense.strength = 20;
  ratings.overrides.LG = { strength: 95 };
  assert.deepEqual(ratingFor('HB', ratings), { size: 70, strength: 50 });
  assert.deepEqual(ratingFor('LG', ratings), { size: 70, strength: 95 });
  assert.deepEqual(ratingFor('MIKE', ratings), { size: 50, strength: 20 });
});

test('an override of 0 counts as set', () => {
  const ratings = defaultRatings();
  ratings.overrides.FB = { size: 0 };
  assert.equal(ratingFor('FB', ratings).size, 0);
});

test('validatePlay accepts a legal play', () => {
  assert.doesNotThrow(() => validatePlay(basicPlay()));
});

test('validatePlay names the player at fault', () => {
  const offside = basicPlay();
  offside.players[OFFENSE_IDS.indexOf('TE')].y = 1;
  assert.throws(() => validatePlay(offside), /TE/);

  const wide = basicPlay();
  wide.players[OFFENSE_IDS.indexOf('X')].x = -30;
  assert.throws(() => validatePlay(wide), /X/);

  const nan = basicPlay();
  nan.players[OFFENSE_IDS.indexOf('FB')].path = [{ x: 1, y: NaN }];
  assert.throws(() => validatePlay(nan), /FB/);

  const long = basicPlay();
  long.players[OFFENSE_IDS.indexOf('HB')].path = Array.from({ length: 13 }, (_, i) => ({ x: 0, y: i }));
  assert.throws(() => validatePlay(long), /HB/);
});

test('validatePlay rejects a missing player, a wrong order and an ineligible carrier', () => {
  const missing = basicPlay();
  missing.players.pop();
  assert.throws(() => validatePlay(missing), /11 players/);

  const shuffled = basicPlay();
  shuffled.players.reverse();
  assert.throws(() => validatePlay(shuffled), /order/);

  assert.throws(() => validatePlay({ ...basicPlay(), carrier: 'C' }), /carrier/);
  assert.throws(() => validatePlay({ ...basicPlay(), carrier: 'MIKE' }), /carrier/);
});

test('validateRatings rejects values outside 0-100 and unknown players', () => {
  assert.doesNotThrow(() => validateRatings(defaultRatings()));
  const high = defaultRatings();
  high.offense.size = 101;
  assert.throws(() => validateRatings(high), /offense.*size/);
  const bad = defaultRatings();
  bad.overrides.LG = { strength: 'big' };
  assert.throws(() => validateRatings(bad), /LG.*strength/);
  const unknown = defaultRatings();
  unknown.overrides.KICKER = { size: 50 };
  assert.throws(() => validateRatings(unknown), /KICKER/);
});
