// Dev-only benchmark (PLAN 3.1): average physics step time over the first simulated second for a
// 12x12x15 hollow shell released as single blocks vs. as chunks, default shatter settings.
// Run from shots/city-smash/:  node scripts/bench-physics.mjs
import RAPIER from '@dimforge/rapier3d-compat';
import { createPhysics, FIXED_DT } from '../src/physics.js';

const BASE_Y = 2; // shell floats 2 units up, so everything falls and lands within the first second: a shell resting on the ground barely moves
const STEPS = Math.round(1 / FIXED_DT);

function hollowShell(w, d, h, slabEvery) {
  const blocks = [];
  for (let y = 0; y < h; y++) {
    const isSlab = y % slabEvery === 0 || y === h - 1;
    for (let z = 0; z < d; z++)
      for (let x = 0; x < w; x++) {
        const onWall = x === 0 || x === w - 1 || z === 0 || z === d - 1;
        if (!onWall && !isSlab) continue;
        blocks.push({ id: blocks.length, x, y: y + BASE_Y, z, buildingId: 0, color: 0xb8b2a7 });
      }
  }
  return blocks;
}

// Seeded RNG (mulberry32) for the sideways nudge.
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function run(label, release) {
  const blocks = hollowShell(12, 12, 15, 3);
  const physics = createPhysics(RAPIER, blocks);
  release(physics, blocks);
  const times = [];
  for (let i = 0; i < STEPS; i++) {
    const t0 = performance.now();
    physics.step();
    times.push(performance.now() - t0);
  }
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const { bodies, chunks, shatteredSingles } = physics.bodyCounts();
  console.log(`${label}: avg ${avg.toFixed(2)} ms/step over ${STEPS} steps (blocks ${blocks.length}, bodies at end ${bodies}, chunks ${chunks}, shattered singles ${shatteredSingles})`);
  physics.dispose();
  return avg;
}

await RAPIER.init();
// Warm-up so JIT and WASM startup don't land in the first measured run.
run('warm-up', (p, blocks) => p.release(blocks.map((b) => b.id)));
// The same seeded sideways nudge for both runs, so the comparison is like for like.
const nudge = () => {
  const rand = rng(12345);
  return { x: (rand() - 0.5) * 4, y: 0, z: (rand() - 0.5) * 4 };
};
const single = run('single blocks (release)', (p, blocks) => p.release(blocks.map((b) => b.id), { velocity: nudge() }));
const chunked = run('chunks (releaseAsChunks)', (p, blocks) => p.releaseAsChunks(blocks.map((b) => b.id), { velocity: nudge() }));
console.log(`ratio chunks / single = ${(chunked / single).toFixed(3)} (must be <= 0.5)`);
if (!(chunked / single <= 0.5)) {
  console.error('FAIL: chunks are not at most half the cost of single blocks');
  process.exit(1);
}
