import RAPIER from '@dimforge/rapier3d-compat';
import './style.css';
import { createView } from './render.js';
import { makeTestScene } from './testScene.js';
import { generateCity, mulberry32 } from './city.js';
import { createStructure } from './structure.js';
import { createPhysics, FIXED_DT } from './physics.js';
import { createFixedStepper } from './loop.js';
import { bringDown, largestBuildingId } from './collapse.js';
import { createDebug } from './debug.js';
import { createLauncher } from './launcher.js';
import { createScore } from './score.js';
import { createHud } from './hud.js';

const MAX_STEPS_PER_FRAME = 2;
// A second, catch-up step runs only if the first took less than this. When physics can't keep up (a
// huge debris pile), the game goes into slow motion instead of making slow frames slower (Q, 3.5).
const CATCH_UP_MS = 8;
// Retired (disabled) bodies are removed only after this long with nothing released
// and nothing fast, a few ms per frame: each removal costs ~120 us in a full city.
const QUIET_SECONDS = 1;
const GC_BUDGET_MS = 2;

function parseSeed(raw) {
  if (!/^-?\d+$/.test(raw)) throw new Error(`?seed expects an integer, got ${JSON.stringify(raw)}`);
  return Number(raw);
}

const randomSeed = () => Math.floor(Math.random() * 2 ** 31);

// ?bench keeps the 1.1 test building so bench numbers stay comparable with 1.3's.
// Otherwise a city: ?seed=<int> reproduces one, else a random seed (shown in ?debug).
function initialWorld(params) {
  if (params.has('bench')) return { seed: null, ...makeTestScene() };
  const seed = params.has('seed') ? parseSeed(params.get('seed')) : randomSeed();
  return { seed, ...generateCity(seed) };
}

// Builds one complete world (physics, structure, view, launcher, score) and
// returns { ...hooks for debug, step(dt), destroy() }. Everything it creates is
// released by destroy(); New city is destroy() then build with a new seed.
function buildWorld(worldData, hud) {
  const { blocks, launcher } = worldData;
  // `view` is created below; the callback only runs once balls exist.
  const physics = createPhysics(RAPIER, blocks, { onBallRemoved: (body) => view.removeBall(body) });
  const structure = createStructure(blocks);
  const rand = mulberry32(worldData.seed ?? 1);
  const view = createView(document.getElementById('app'), worldData);
  const controls = createLauncher({ view, physics, launcher });
  const score = createScore(blocks);
  const stepper = createFixedStepper(stepWorld, FIXED_DT, MAX_STEPS_PER_FRAME, { catchUpMs: CATCH_UP_MS });
  let collapses = 0;

  // Brings down what structural analysis says must fall, as rigid chunks.
  function collapse(fall) {
    const ids = bringDown(fall, { physics, blocks, rand });
    if (ids.length === 0) return;
    score.track(ids); // chunk releases are never reported by physics.step()
    collapses++;
  }

  // One physics step: blocks knocked loose by impacts go to structural
  // analysis, and whatever it says must fall comes down as chunks. Chunk and
  // shatter releases are never reported by step(), so nothing is fed twice;
  // chunks tearing through lower floors ARE reported, so collapses progress.
  function stepWorld() {
    const hit = physics.step();
    controls.afterStep();
    if (hit.length === 0) return;
    score.track(hit);
    collapse(structure.release(hit));
  }

  // Dev aid: topple what's left of a building from the ground up.
  function collapseBuilding(buildingId) {
    const ids = blocks.filter((b) => b.buildingId === buildingId && structure.isFrozen(b.id)).map((b) => b.id);
    if (ids.length === 0) throw new Error(`collapseBuilding: building ${buildingId} has no standing blocks`);
    structure.release(ids);
    const mean = (axis) => ids.reduce((sum, id) => sum + blocks[id][axis] + 0.5, 0) / ids.length;
    collapse({ dropped: [], toppled: [{ buildingId, ids, y: 0, support: { x: mean('x'), z: mean('z') } }] });
  }

  // DevTools aid (?debug): aim at `target` if given, then fire with the current
  // power and size. Returns false while the launcher is cooling down.
  function fire({ target } = {}) {
    if (target) controls.aimAt(target);
    return controls.fire();
  }

  // Returns the physics ms spent and the step count, for the debug overlay.
  function frame(dt) {
    const t0 = performance.now();
    const steps = stepper.advance(dt);
    const physicsMs = performance.now() - t0;
    if (physics.retiredCount() > 0 && physics.quietSteps() * FIXED_DT >= QUIET_SECONDS) {
      physics.collectGarbage({ budgetMs: GC_BUDGET_MS });
    }
    controls.update();
    hud.setScore(score.update((id) => physics.getBlockPose(id)));
    view.syncBlocks(physics);
    return { physicsMs, steps };
  }

  return {
    seed: worldData.seed,
    frame,
    view,
    setFreeCamera(on) {
      view.setFreeCamera(on);
      controls.setAiming(!on); // the mouse moves one or the other
    },
    debugDeps: {
      physics,
      blocks,
      fire,
      world: {
        launcher: controls,
        seed: worldData.seed,
        buildings: new Set(blocks.map((b) => b.buildingId)).size,
        structure,
        collapseBuilding,
        largestBuildingId: () => largestBuildingId(blocks),
        collapses: () => collapses,
        score: () => score.value(),
        camera: () => view.camera.position.toArray(),
      },
    },
    destroy() {
      view.dispose(); // stops the render loop, frees GPU resources, removes the canvas
      controls.dispose();
      physics.dispose();
    },
  };
}

async function main() {
  await RAPIER.init();
  console.log(`City Smash: Rapier ${RAPIER.version()} ready`);

  const params = new URLSearchParams(location.search);
  let current = null;
  let debug = null;

  function run(world) {
    current = world;
    world.view.start((dt) => {
      const { physicsMs, steps } = world.frame(dt);
      if (debug) debug.recordFrame(dt, physicsMs, steps);
    });
  }

  // New city: tear the whole world down, then build a fresh one. The HUD and
  // the debug overlay persist; the score starts at 0 because the new world's is.
  function newCity(seed = randomSeed()) {
    const worldData = { seed, ...generateCity(seed) }; // generate first: a bad seed must not leave us with no world
    current.destroy();
    current = null;
    freeCamera = false; // the new world's view starts at the cannon
    hud.setFreeCamera(false);
    hud.setScore(0);
    run(buildWorld(worldData, hud));
    if (debug) debug.bind(current.debugDeps);
  }

  let freeCamera = false;
  function toggleCamera() {
    freeCamera = !freeCamera;
    current.setFreeCamera(freeCamera);
    hud.setFreeCamera(freeCamera);
  }

  const hud = createHud({ onNewCity: () => newCity(), onToggleCamera: toggleCamera });
  const first = buildWorld(initialWorld(params), hud);
  debug = createDebug({ params, ...first.debugDeps, app: { newCity } });
  run(first);
}

main().catch((err) => {
  console.error('City Smash failed to start:', err);
  const message = document.createElement('p');
  message.className = 'fatal';
  message.textContent = `City Smash failed to start: ${err.message}`;
  document.body.append(message);
});
