import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFENSE_IDS, MAX_X, OFFENSE_IDS } from '../src/sim/contract.js';
import { alignDefense, readFormation } from '../src/sim/align.js';
import { HEAVY, I_FORM, SPREAD, makePlay } from '../src/sim/presets.js';
import { mulberry32 } from '../src/sim/rng.js';

const players = (formation) => makePlay(formation, 'HB').players;
const defend = (formation) => Object.fromEntries(alignDefense(players(formation)).map((d) => [d.id, d]));
const mirror = (formation) => Object.fromEntries(Object.entries(formation).map(([id, [x, y]]) => [id, [-x, y]]));
const inBox = (d) => Object.values(d).filter((p) => Math.abs(p.x) < 6.5 && p.y < 6).length;

test('alignment returns all 11 defenders, in order, on their side of the ball', () => {
  const spots = alignDefense(players(I_FORM));
  assert.deepEqual(spots.map((s) => s.id), DEFENSE_IDS);
  assert.ok(spots.every((s) => s.y > 0));
});

test('the defense never sees the arrows or the carrier', () => {
  const plain = makePlay(I_FORM, 'HB');
  const drawn = makePlay(I_FORM, 'FB', { HB: [[-5, -3], [-12, 4]], LG: [[3, -2], [4, 4]] });
  assert.deepEqual(alignDefense(drawn.players), alignDefense(plain.players));
});

test('the front shifts to the strong side, and mirrors when the formation flips', () => {
  assert.equal(readFormation(players(I_FORM)).strong, 1);
  assert.equal(readFormation(players(mirror(I_FORM))).strong, -1);
  assert.ok(defend(I_FORM).SAM.x > 0 && defend(I_FORM).SS.x > 0);
  assert.ok(defend(mirror(I_FORM)).SAM.x < 0 && defend(mirror(I_FORM)).SS.x < 0);
});

test('a heavier formation draws more defenders into the box', () => {
  const boxes = [SPREAD, I_FORM, HEAVY].map((f) => readFormation(players(f)).box);
  assert.deepEqual(boxes, [6, 7, 9]);
  assert.ok(inBox(defend(HEAVY)) > inBox(defend(I_FORM)), 'heavy should out-box the I-form');
  assert.ok(inBox(defend(SPREAD)) < inBox(defend(I_FORM)), 'spread should lighten the box');
  assert.ok(defend(HEAVY).SS.y < defend(I_FORM).SS.y, 'the strong safety walks down');
});

test('slot receivers pull both outside linebackers out of the box', () => {
  const d = defend(SPREAD);
  assert.ok(d.SAM.x > 6, `SAM at ${d.SAM.x}`);
  assert.ok(d.WILL.x < -6, `WILL at ${d.WILL.x}`);
});

test('corners cover the two widest receivers', () => {
  const d = defend(I_FORM);
  assert.ok(Math.abs(d.CB1.x - -16) < 0.5);
  assert.ok(Math.abs(d.CB2.x - 13) < 0.5);
});

test('moving one tight end across the formation moves the defense', () => {
  const flipped = { ...I_FORM, TE: [-4.2, -0.9] };
  assert.notDeepEqual(defend(flipped), defend(I_FORM));
});

test('3,000 random formations, a third all on one side, all produce a usable alignment', () => {
  const rand = mulberry32(42);
  for (let n = 0; n < 3000; n++) {
    const oneSided = n % 3 === 0;
    const offense = OFFENSE_IDS.map((id) => ({
      id,
      x: oneSided ? rand() * MAX_X : (rand() * 2 - 1) * MAX_X,
      y: -0.5 - rand() * 10,
    }));
    const spots = alignDefense(offense);
    for (const s of spots) {
      assert.ok(Number.isFinite(s.x) && Number.isFinite(s.y), `formation ${n}: ${s.id} at ${s.x}, ${s.y}`);
      assert.ok(Math.abs(s.x) <= MAX_X && s.y > 0, `formation ${n}: ${s.id} off the field at ${s.x}, ${s.y}`);
    }
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) {
        const gap = Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y);
        assert.ok(gap > 1, `formation ${n}: ${spots[i].id} and ${spots[j].id} overlap (${gap.toFixed(2)} yd)`);
      }
    }
  }
});

test('everyone stacked on one spot still produces a usable alignment', () => {
  const spots = alignDefense(OFFENSE_IDS.map((id) => ({ id, x: 25, y: -0.5 })));
  assert.ok(spots.every((s) => Math.abs(s.x) <= MAX_X && s.y > 0));
});
