// Dev aids behind URL params (PLAN.md "Debug URL params"):
//   ?debug      fps / physics / body-count overlay and window.__citySmash
//   ?bench=<n>  release the top n blocks at once, measure 3 s, log one line
//   ?autofire=<n>  (needs ?debug) fire n balls, 2 per second, through the launcher controller at
//               random buildings with random size, power and weight; seeded, so runs repeat
import { createFrameWindow, frameStats, parseBenchCount } from './loop.js';
import { mulberry32 as cityRandom } from './city.js';
import { POWER_MIN, POWER_MAX, RADIUS_MIN, RADIUS_MAX, RADIUS_STEP, WEIGHT_MIN, WEIGHT_MAX } from './launcher.js';

const FPS_WINDOW_SECONDS = 5;
const BENCH_SECONDS = 3;
const BENCH_SIDEWAYS_SPEED = 1; // +-1 u/s per axis
const BENCH_SEED = 0x5eed;
const AUTOFIRE_INTERVAL_SECONDS = 0.5; // 2 balls per second
const AUTOFIRE_SEED_OFFSET = 0xa07f;

/** Validates a `?autofire=<n>` value: a positive integer. */
function parseAutofireCount(raw) {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) throw new Error(`?autofire expects a positive integer, got ${JSON.stringify(raw)}`);
  return Number(raw);
}

// mulberry32: small seeded PRNG so a bench run is repeatable. Never Math.random.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param {{ params: URLSearchParams, physics: object, blocks: object[], fire: (opts?: {target?: {x:number,y:number,z:number}}) => void,
 *   world: { seed: number|null, buildings: number, structure: object, collapseBuilding: (id: number) => void,
 *            largestBuildingId: () => number, collapses: () => number, launcher: object } }} deps
 *   world.launcher is launcher.js's controller (aimAt, setPower, setRadius, setWeight, state, lastShot, fire).
 *   world.score() -> current score (3.4).
 * @param {{ newCity: (seed?: number) => void }} app  3.4: rebuilds the world (random seed unless given).
 * @returns {{ stats: object, recordFrame(dtSeconds: number, physicsMs: number, steps: number): void,
 *             bind(deps: { physics, blocks, fire, world }): void } | null}
 *   null when neither ?debug nor ?bench is present. There is ONE overlay element and ONE
 *   window.__citySmash for the page's lifetime; New city calls bind() with the new world's
 *   deps, which repoints both (and restarts ?bench and ?autofire) without creating anything new.
 */
export function createDebug({ params, physics, blocks, fire, world, app }) {
  if (!app || typeof app.newCity !== 'function') throw new Error('createDebug expects app.newCity');
  const showOverlay = params.has('debug');
  const benchCount = params.has('bench') ? parseBenchCount(params.get('bench'), blocks.length) : null;
  if (!showOverlay && benchCount === null) return null;

  // Everything world-specific lives in ctx; bind() swaps it.
  let ctx = null;
  function checkDeps(deps) {
    const w = deps.world;
    if (!w || typeof w.collapses !== 'function' || typeof w.score !== 'function' || !w.launcher) {
      throw new Error('createDebug expects world hooks (seed, buildings, structure, collapseBuilding, largestBuildingId, collapses, score, launcher)');
    }
  }
  const fpsWindow = createFrameWindow(FPS_WINDOW_SECONDS);
  // Rolling physics cost over the same 5 s: [dtSeconds, physicsMs, steps] per frame.
  const physicsWindow = [];
  const stats = {
    fpsAvg: 0, fpsMin: 0, physicsMsPerStep: 0, frozen: 0, dynamic: 0, balls: 0,
    bodies: 0, chunks: 0, shatteredSingles: 0, collapses: 0, retired: 0, bench: null,
  };

  let overlay = null;
  if (showOverlay) {
    overlay = document.createElement('pre');
    overlay.className = 'debug-overlay';
    document.body.append(overlay);
    window.__citySmash = { stats, newCity: (seed) => app.newCity(seed) };
  }

  const freshBench = () => ({ n: benchCount, started: false, frameMs: [], physicsMs: 0, physicsSteps: 0, elapsed: 0 });
  let bench = benchCount === null ? null : freshBench();

  const autofireCount = params.has('autofire') ? parseAutofireCount(params.get('autofire')) : null;
  if (autofireCount !== null && !showOverlay) throw new Error('?autofire needs ?debug (it reports its progress in the overlay)');
  let autofire = null; // set by bind(): it fires through the current world's launcher

  function bind(deps) {
    checkDeps(deps);
    ctx = deps;
    if (window.__citySmash) {
      Object.assign(window.__citySmash, {
        physics: deps.physics,
        blocks: deps.blocks,
        fire: deps.fire,
        seed: deps.world.seed,
        structure: deps.world.structure,
        collapseBuilding: deps.world.collapseBuilding,
        largestBuildingId: deps.world.largestBuildingId,
        launcher: deps.world.launcher,
        score: deps.world.score,
        camera: deps.world.camera,
      });
    }
    if (bench) bench = freshBench();
    stats.bench = null;
    if (autofireCount !== null) autofire = createAutofire(autofireCount, deps.blocks, deps.world);
  }
  bind({ physics, blocks, fire, world });

  function startBench() {
    // Test-building ids increase with y, so the highest ids are the top layers.
    const random = mulberry32(BENCH_SEED);
    const sideways = () => (random() * 2 - 1) * BENCH_SIDEWAYS_SPEED;
    const { blocks, physics } = ctx;
    const first = blocks.length - bench.n;
    for (let id = first; id < blocks.length; id++) {
      physics.release([id], { velocity: { x: sideways(), y: 0, z: sideways() } });
    }
    bench.started = true;
  }

  function finishBench() {
    const { frames, avg, p95, max } = frameStats(bench.frameMs);
    const physicsAvg = bench.physicsSteps === 0 ? 0 : bench.physicsMs / bench.physicsSteps;
    const line =
      `City Smash bench: n=${bench.n} frames=${frames} frame avg=${avg.toFixed(2)}ms p95=${p95.toFixed(2)}ms max=${max.toFixed(2)}ms ` +
      `physics avg=${physicsAvg.toFixed(2)}ms/step`;
    console.log(line);
    stats.bench = line;
    bench.done = true;
  }

  function recordFrame(dtSeconds, physicsMs, steps) {
    if (dtSeconds > 0) {
      fpsWindow.push(dtSeconds);
      physicsWindow.push([dtSeconds, physicsMs, steps]);
      let total = physicsWindow.reduce((sum, e) => sum + e[0], 0);
      while (physicsWindow.length > 1 && total - physicsWindow[0][0] >= FPS_WINDOW_SECONDS) total -= physicsWindow.shift()[0];
    }
    const { fpsAvg, fpsMin } = fpsWindow.summary();
    const ms = physicsWindow.reduce((sum, e) => sum + e[1], 0);
    const nSteps = physicsWindow.reduce((sum, e) => sum + e[2], 0);
    Object.assign(
      stats,
      { fpsAvg, fpsMin, physicsMsPerStep: nSteps === 0 ? 0 : ms / nSteps, collapses: ctx.world.collapses(), retired: ctx.physics.retiredCount() },
      ctx.physics.counts(),
      ctx.physics.bodyCounts(),
    );

    if (autofire) autofire.frame(dtSeconds);
    if (autofire) stats.autofire = autofire.progress();

    if (bench && !bench.done) {
      if (!bench.started) {
        startBench(); // the first frame is not measured: it only starts the clock
      } else if (dtSeconds > 0) {
        bench.frameMs.push(dtSeconds * 1000);
        bench.physicsMs += physicsMs;
        bench.physicsSteps += steps;
        bench.elapsed += dtSeconds;
        if (bench.elapsed >= BENCH_SECONDS) finishBench();
      }
    }

    if (overlay) {
      overlay.textContent =
        `seed ${ctx.world.seed ?? 'test building'}  buildings ${ctx.world.buildings}  blocks ${ctx.blocks.length}  score ${ctx.world.score()}\n` +
        `fps ${stats.fpsAvg.toFixed(1)} avg / ${stats.fpsMin.toFixed(1)} min (5 s)\n` +
        `physics ${stats.physicsMsPerStep.toFixed(2)} ms/step\n` +
        `frozen ${stats.frozen}  dynamic ${stats.dynamic}  balls ${stats.balls}\n` +
        `bodies ${stats.bodies}  chunks ${stats.chunks}  shattered ${stats.shatteredSingles}  collapses ${stats.collapses}  retired ${stats.retired}` +
        (benchCount === null ? '' : `\n${stats.bench ?? `bench n=${benchCount} running...`}`) +
        (autofire ? `\n${autofire.line()}` : '');
    }
  }

  return { stats, recordFrame, bind };
}

// Fires `n` balls, one every AUTOFIRE_INTERVAL_SECONDS of frame time, through the launcher controller.
// Each shot aims at the middle of a random building with a random size, power and weight across
// the controls' full ranges. Tracks the slowest single frame from the first shot on.
export function createAutofire(n, blocks, { launcher, seed }) {
  const random = cityRandom((seed ?? 1) + AUTOFIRE_SEED_OFFSET);
  const boxes = new Map(); // buildingId -> bounding box
  for (const b of blocks) {
    const box = boxes.get(b.buildingId);
    if (!box) boxes.set(b.buildingId, { minX: b.x, maxX: b.x + 1, minY: b.y, maxY: b.y + 1, minZ: b.z, maxZ: b.z + 1 });
    else {
      box.minX = Math.min(box.minX, b.x); box.maxX = Math.max(box.maxX, b.x + 1);
      box.minY = Math.min(box.minY, b.y); box.maxY = Math.max(box.maxY, b.y + 1);
      box.minZ = Math.min(box.minZ, b.z); box.maxZ = Math.max(box.maxZ, b.z + 1);
    }
  }
  const buildings = [...boxes.values()];
  if (buildings.length === 0) throw new Error('?autofire: the scene has no buildings to aim at');
  const radiusSteps = Math.round((RADIUS_MAX - RADIUS_MIN) / RADIUS_STEP);

  let fired = 0;
  let wait = 0; // seconds until the next shot; 0 fires on the first frame
  let pending = null; // the next shot's random choices, kept until the launcher accepts it
  let slowestFrameMs = 0;
  let finished = false;

  function pickShot() {
    const box = buildings[Math.floor(random() * buildings.length)];
    return {
      target: { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2, z: (box.minZ + box.maxZ) / 2 },
      radius: RADIUS_MIN + Math.floor(random() * (radiusSteps + 1)) * RADIUS_STEP,
      power: POWER_MIN + Math.floor(random() * (POWER_MAX - POWER_MIN + 1)),
      weight: WEIGHT_MIN + Math.floor(random() * (WEIGHT_MAX - WEIGHT_MIN + 1)),
    };
  }

  return {
    frame(dtSeconds) {
      if (!(dtSeconds > 0)) return;
      if (fired > 0) slowestFrameMs = Math.max(slowestFrameMs, dtSeconds * 1000);
      if (fired >= n) return;
      wait -= dtSeconds;
      if (wait > 0) return;
      pending ??= pickShot();
      launcher.aimAt(pending.target);
      launcher.setRadius(pending.radius);
      launcher.setPower(pending.power);
      launcher.setWeight(pending.weight);
      if (!launcher.fire()) return; // cooling down: retry next frame with the same choices
      pending = null;
      fired++;
      wait = AUTOFIRE_INTERVAL_SECONDS;
      if (fired === n && !finished) {
        finished = true;
        console.log(`City Smash autofire: fired ${n} balls (seed ${seed})`);
      }
    },
    progress: () => ({ n, fired, done: fired >= n, slowestFrameMs }),
    line: () => `autofire ${fired}/${n}${fired >= n ? ' done' : ''}  slowest frame ${slowestFrameMs.toFixed(0)} ms`,
  };
}
