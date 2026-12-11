// Visitors will draw nonsense. Whatever they draw, the play has to run and end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HZ, MAX_PATH_POINTS, MAX_X, MIN_OFFENSE_Y, OFFENSE_IDS, PLAYER_COUNT, PLAYER_IDS, validateRecording } from '../src/sim/contract.js';
import { mulberry32 } from '../src/sim/rng.js';
import { simulate } from '../src/sim/simulate.js';

const PLAYS = 400;
const LONGEST = 12 * HZ + 21 + 1; // the time limit, plus the moments after the whistle
const FASTEST = 1; // yards anyone could possibly move in one tick, being shoved and all

function randomPlay(rand) {
  const between = (lo, hi) => lo + rand() * (hi - lo);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const style = pick(['anywhere', 'anywhere', 'stacked', 'line']); // how the players are spread out
  const stack = { x: between(-MAX_X, MAX_X), y: between(-3, -0.5) };
  const players = OFFENSE_IDS.map((id, i) => {
    const x = style === 'stacked' ? stack.x : style === 'line' ? i * 2 - 10 : between(-MAX_X, MAX_X);
    const y = style === 'stacked' ? stack.y : style === 'line' ? -1 : between(MIN_OFFENSE_Y, -0.5);
    const points = rand() < 0.4 ? 0 : Math.floor(rand() * (MAX_PATH_POINTS + 1));
    const reach = pick([3, 15, 80]); // scribbles, ordinary arrows, and arrows off the edge of the world
    const path = Array.from({ length: points }, () => ({ x: x + between(-reach, reach), y: y + between(-reach, reach) }));
    if (points > 1 && rand() < 0.2) path.fill(path[0]); // the same point over and over
    return { id, x, y, path };
  });
  return { players, carrier: pick(OFFENSE_IDS.filter((id) => id !== 'C')) };
}

function randomRatings(rand) {
  const rating = () => [0, 50, 100, Math.floor(rand() * 101)][Math.floor(rand() * 4)];
  const overrides = {};
  for (const id of PLAYER_IDS) if (rand() < 0.2) overrides[id] = rand() < 0.5 ? { size: rating() } : { size: rating(), strength: rating() };
  return { offense: { size: rating(), strength: rating() }, defense: { size: rating(), strength: rating() }, overrides };
}

test(`${PLAYS} random plays all run, end, and never fling anyone across the field`, () => {
  const rand = mulberry32(2026);
  const ends = {};
  const carriers = new Set();
  for (let n = 1; n <= PLAYS; n++) {
    const play = randomPlay(rand);
    const ratings = randomRatings(rand);
    const label = `play ${n}: ${JSON.stringify({ play, ratings })}`;
    let rec;
    try {
      rec = simulate({ play, ratings, seed: n });
      validateRecording(rec); // also rejects NaN anywhere
    } catch (error) {
      throw new Error(`${error.message}\n${label}`, { cause: error });
    }
    assert.ok(rec.ticks <= LONGEST, `ran for ${rec.ticks} ticks\n${label}`);
    ends[rec.result.end] = (ends[rec.result.end] ?? 0) + 1;
    carriers.add(play.carrier);
    for (let i = PLAYER_COUNT * 2; i < rec.pos.length; i += 2) {
      const step = Math.hypot(rec.pos[i] - rec.pos[i - PLAYER_COUNT * 2], rec.pos[i + 1] - rec.pos[i + 1 - PLAYER_COUNT * 2]);
      if (step > FASTEST) {
        const tick = Math.floor(i / (PLAYER_COUNT * 2));
        assert.fail(`${PLAYER_IDS[(i / 2) % PLAYER_COUNT]} jumped ${step.toFixed(1)} yd at tick ${tick}\n${label}`);
      }
    }
  }
  assert.equal(carriers.size, OFFENSE_IDS.length - 1, 'every eligible player should have had a turn carrying');
  assert.ok(Object.keys(ends).length >= 3, `expected a mix of endings, got ${JSON.stringify(ends)}`);
});
