// Dev-only benchmark (PLAN 3.5): a headless replica of `?seed=42&debug&autofire=60`.
// Uses the real modules (city, structure, physics, collapse, and debug.js's autofire picker) and
// main.js's step/collapse/garbage logic, with a fake launcher that computes the same shot as
// launcher.js. Steps in simulated time (1/60 s per frame), so it reports per-step cost over the run,
// not wall-clock fps. Estimated fps ~ 1000 / max(16.7, step ms + ~3 ms render).
// Run from shots/city-smash/:  node scripts/bench-autofire.mjs [--seed 42] [--balls 60] [--tail 25]
import { execSync } from 'node:child_process';
import RAPIER from '@dimforge/rapier3d-compat';
import { generateCity, mulberry32 } from '../src/city.js';
import { createStructure } from '../src/structure.js';
import { createPhysics, FIXED_DT } from '../src/physics.js';
import { buildingCenters, collapseImpulse } from '../src/collapse.js';
import { createAutofire } from '../src/debug.js';
import { launchOrigin } from '../src/trajectory.js';
import { BARREL_LENGTH } from '../src/render.js';

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : Number(process.argv[i + 1]);
};
const SEED = arg('seed', 42);
const BALLS = arg('balls', 60);
const TAIL_SECONDS = arg('tail', 40);
const QUIET_SECONDS = 1;
const GC_BUDGET_MS = 2;

// CPU time of this process (user + system), in ms. Immune to other processes stealing the core,
// unlike performance.now(), which inflates every number on a busy machine.
const cpuMs = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };


// Power source matters: macOS throttles on battery, so numbers from different sources aren't comparable.
const power = (() => { try { return execSync('pmset -g batt', { encoding: 'utf8' }).split('\n')[0].trim(); } catch { return 'power source unknown'; } })();
console.log(`power: ${power}`);
await RAPIER.init();
// Candidate experiments hook in here (never committed): physics options, ball tweaks.
export async function runAutofire({ physicsOptions = {}, onBall = null, quiet = false } = {}) {
  const world = generateCity(SEED);
  const { blocks, launcher } = world;
  const physics = createPhysics(RAPIER, blocks, physicsOptions);
  const structure = createStructure(blocks);
  const centers = buildingCenters(blocks);
  const rand = mulberry32(SEED);

  function releaseCollapse(ids) {
    const byBuilding = new Map();
    for (const id of ids) {
      const b = blocks[id].buildingId;
      if (!byBuilding.has(b)) byBuilding.set(b, []);
      byBuilding.get(b).push(id);
    }
    for (const [b, group] of byBuilding) {
      physics.releaseAsChunks(group, { impulseFor: (c) => collapseImpulse(c, centers.get(b), rand) });
    }
  }

  // Same shot geometry as launcher.js recompute().
  let aim = { ...launcher.target };
  let power = 40, radius = 1, weight = 8;
  const fake = {
    aimAt: (p) => { aim = p; },
    setPower: (v) => { power = v; },
    setRadius: (v) => { radius = v; },
    setWeight: (v) => { weight = v; },
    fire() {
      const pv = launcher.position;
      const dx = aim.x - pv.x, dy = aim.y - pv.y, dz = aim.z - pv.z;
      const len = Math.hypot(dx, dy, dz);
      const d = { x: dx / len, y: dy / len, z: dz / len };
      const tip = { x: pv.x + d.x * BARREL_LENGTH, y: pv.y + d.y * BARREL_LENGTH, z: pv.z + d.z * BARREL_LENGTH };
      const body = physics.fireBall({ position: launchOrigin(tip, radius), velocity: { x: d.x * power, y: d.y * power, z: d.z * power }, radius, density: weight });
      if (onBall) onBall(body, { power, radius, weight });
      return true;
    },
  };
  const origLog = console.log;
  console.log = () => {};
  const autofire = createAutofire(BALLS, blocks, { launcher: fake, seed: SEED });
  console.log = origLog;

  const maxFrames = Math.round((BALLS / 2 + TAIL_SECONDS) * 60);
  const rows = [];
  let bucket = { step: 0, stepMax: 0, gc: 0, sync: 0, n: 0 };
  let fireEndFrame = null;
  let calmFrames = 0;
  const steps = []; // [simSeconds, stepMs] for every step
  for (let f = 0; f < maxFrames; f++) {
    autofire.frame(FIXED_DT);
    const t0 = cpuMs();
    const hit = physics.step();
    if (hit.length > 0) {
      const fall = structure.release(hit);
      if (fall.length > 0) releaseCollapse(fall);
    }
    const t1 = cpuMs();
    if (physics.retiredCount() > 0 && physics.quietSteps() * FIXED_DT >= QUIET_SECONDS) physics.collectGarbage({ budgetMs: GC_BUDGET_MS });
    const t2 = cpuMs();
    // Upper-bound proxy for render.syncBlocks: the real one rewrites only blocks that moved.
    for (const id of physics.releasedIds()) physics.getBlockPose(id);
    const t3 = cpuMs();
    steps.push([(f + 1) / 60, t1 - t0]);
    bucket.step += t1 - t0; bucket.stepMax = Math.max(bucket.stepMax, t1 - t0);
    bucket.gc += t2 - t1; bucket.sync += t3 - t2; bucket.n++;
    if (fireEndFrame === null && autofire.progress().done) fireEndFrame = f;
    if (bucket.n === 60) {
      let active = 0;
      physics.world.forEachActiveRigidBody(() => { active++; });
      const bc = physics.bodyCounts();
      const c = physics.counts();
      rows.push({ t: (f + 1) / 60, step: bucket.step / 60, stepMax: bucket.stepMax, gc: bucket.gc / 60, sync: bucket.sync / 60, active, bodies: bc.bodies, chunks: bc.chunks, singles: bc.shatteredSingles, dynamic: c.dynamic, balls: c.balls, retired: physics.retiredCount() });
      bucket = { step: 0, stepMax: 0, gc: 0, sync: 0, n: 0 };
      if (rows.length % 10 === 0) process.stderr.write(`  ... ${rows.length} s simulated, step avg ${rows.at(-1).step.toFixed(1)} ms\n`);
      calmFrames = fireEndFrame !== null && active < 20 ? calmFrames + 1 : 0;
      if (calmFrames >= 3) break; // settled for 3 s
    }
  }
  const last = rows.at(-1);
  const result = { rows, steps, fireEndSecond: (fireEndFrame + 1) / 60, dynamic: last.dynamic, bodies: last.bodies, blocks: blocks.length };
  physics.dispose();
  if (!quiet) report(result);
  return result;
}

export function report({ rows, steps, fireEndSecond, dynamic, bodies, blocks }) {
  console.log('  t(s)  step avg  step max   gc ms  sync ms  active  bodies  chunks  singles  dynamic  balls  retired');
  for (const r of rows) {
    console.log(`${r.t.toFixed(0).padStart(5)}  ${r.step.toFixed(2).padStart(8)}  ${r.stepMax.toFixed(2).padStart(8)}  ${r.gc.toFixed(2).padStart(6)}  ${r.sync.toFixed(2).padStart(7)}  ${String(r.active).padStart(6)}  ${String(r.bodies).padStart(6)}  ${String(r.chunks).padStart(6)}  ${String(r.singles).padStart(7)}  ${String(r.dynamic).padStart(7)}  ${String(r.balls).padStart(5)}  ${String(r.retired).padStart(7)}`);
  }
  console.log(summarize({ rows, fireEndSecond, dynamic, bodies, blocks }));
  console.log(detail({ rows, steps, fireEndSecond }));
}

// One-line summary: step cost during the run, after it, and the settle time.
export function summarize({ rows, fireEndSecond, dynamic, bodies, blocks }) {
  const during = rows.filter((r) => r.t <= fireEndSecond);
  const after = rows.filter((r) => r.t > fireEndSecond);
  const avg = (rs, k) => (rs.length ? rs.reduce((a, r) => a + r[k], 0) / rs.length : 0);
  const worstStep = Math.max(...rows.map((r) => r.stepMax));
  const settle = rows.find((r) => r.t > fireEndSecond && r.active < 20);
  return `last shot ${fireEndSecond.toFixed(1)} s | step avg during ${avg(during, 'step').toFixed(1)} ms, after ${avg(after, 'step').toFixed(1)} ms, worst ${worstStep.toFixed(1)} ms | ` +
    `settled (<20 active) ${settle ? `at ${settle.t} s (+${(settle.t - fireEndSecond).toFixed(0)} s)` : 'NOT within the run'} | ` +
    `final ${dynamic} dynamic blocks in ${bodies} bodies of ${blocks} blocks`;
}

if (import.meta.url === `file://${process.argv[1]}`) await runAutofire();

// Per-step statistics: p95 / max during the barrage (up to the last shot), when steps last exceeded 12 ms, awake counts.
export function detail({ rows, steps, fireEndSecond }) {
  const during = steps.filter(([t]) => t <= fireEndSecond).map(([, ms]) => ms).sort((a, b) => a - b);
  const p95 = during[Math.ceil(0.95 * during.length) - 1];
  const lastSlow = steps.filter(([, ms]) => ms > 12).at(-1);
  const awakeAt = [10, 20, 30, 40].map((t) => rows.find((r) => r.t === t)?.active ?? '-').join('/');
  const stay = lastSlow ? Math.max(0, lastSlow[0] - fireEndSecond) : 0;
  return `DETAIL barrage step p95 ${p95.toFixed(1)} ms, max ${during.at(-1).toFixed(1)} ms | steps stay <= 12 ms ${stay.toFixed(1)} s after the last shot (last slow step at ${lastSlow ? lastSlow[0].toFixed(1) : '-'} s) | awake at t=10/20/30/40: ${awakeAt}`;
}
