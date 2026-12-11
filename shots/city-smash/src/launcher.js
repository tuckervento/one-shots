// Launcher controls (PLAN 3.3): cursor aim, power, ball size, dotted arc preview, fire.
//
// Aim: where the cursor is in the window sets the cannon's angle (aim.js), so its whole range is
// always in reach. The cursor is tracked over the panels too; only a click on the canvas fires.
// The dotted arc shows the path up to the first thing the ball will touch, marked by a ghost ball.
//
// API:
//   createLauncher({ view, physics, launcher, doc = document, now = performance.now }) -> {
//     update()        once per frame: rebuild the arc (if anything changed) and find what it hits
//     afterStep()     after each physics step: landing tracker for the last fired ball
//     fire() -> bool  false while cooling down
//     setAiming(on)   off (free camera): the mouse neither aims, fires nor sets power; Space fires
//     aimAt({x,y,z}), setPower(u/s), setRadius(r), setWeight(density)
//     state() -> { power, radius, weight, aim: {yaw, pitch}, origin, velocity, arcEnd, impact, dots }
//                     arcEnd: where the arc meets the ground if nothing is in the way;
//                     impact: where the ball first touches something (null if nothing)
//     lastShot() -> { arcEnd, landing, weight, mass, position } | null   landing: where the last
//                     ball's center first came down to y = radius (null until it does);
//                     mass and position are live
//     dispose()
//   }
import * as THREE from 'three';
import { aimDirection, aimFromCursor, aimToward } from './aim.js';
import { BALL_DENSITY } from './physics.js';
import { BALL_COLOR, BARREL_LENGTH } from './render.js';
import { launchOrigin, sampleTrajectory } from './trajectory.js';

export const POWER_MIN = 15;
export const POWER_MAX = 80;
export const POWER_DEFAULT = 40;
export const RADIUS_MIN = 0.5;
export const RADIUS_MAX = 3;
export const RADIUS_STEP = 0.25;
export const RADIUS_DEFAULT = 1;
// Weight is the ball's density relative to a block's (Q, 3.3): mass grows with it.
export const WEIGHT_MIN = 4;
export const WEIGHT_MAX = 32;
export const WEIGHT_DEFAULT = BALL_DENSITY;
export const COOLDOWN_MS = 250;
// A 100 px wheel notch changes power by 2 u/s.
const POWER_PER_WHEEL_PIXEL = 0.02;
const WHEEL_LINE_PIXELS = 33;
const WHEEL_PAGE_PIXELS = 800;
const MAX_DOTS = 300;
const DOT_RADIUS = 0.12;
const DOT_COLOR = 0xffffff;
// The loaded ball sits near the camera; see-through so a big one doesn't hide the arc's start.
const LOADED_OPACITY = 0.5;
const GHOST_OPACITY = 0.45;
// A ball counts as landed once its center is this close to ground contact.
const LANDING_EPSILON = 0.05;

const CONTROL_IDS = {
  power: 'power', powerValue: 'power-value',
  radius: 'radius', radiusValue: 'radius-value',
  weight: 'weight', weightValue: 'weight-value',
};

function findControls(doc) {
  const controls = {};
  for (const [key, id] of Object.entries(CONTROL_IDS)) {
    const element = doc.getElementById(id);
    if (!element) throw new Error(`launcher: index.html is missing the #${id} control`);
    controls[key] = element;
  }
  return controls;
}

function assertVec3(v, name) {
  if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y) || !Number.isFinite(v.z)) {
    throw new Error(`${name} must be {x,y,z} with finite numbers, got ${JSON.stringify(v)}`);
  }
}

export function createLauncher({ view, physics, launcher, doc = document, now = () => performance.now() }) {
  const controls = findControls(doc);
  const pivot = launcher.position;

  let power = POWER_DEFAULT;
  let radius = RADIUS_DEFAULT;
  let weight = WEIGHT_DEFAULT;
  let aim = aimToward(pivot, launcher.target); // { yaw, pitch }
  let aiming = true; // false while the mouse belongs to the free camera
  let dragging = false; // a slider is being dragged: the cursor isn't aiming
  let dirty = true; // shot needs recomputing
  let lastFire = -Infinity;
  let shot = null; // { origin, velocity, points }
  let impact = null; // where the arc first touches something, or null
  let tracked = null; // { body, radius, previous, arcEnd, landing }

  // --- visuals ----------------------------------------------------------------
  const dots = new THREE.InstancedMesh(
    new THREE.SphereGeometry(DOT_RADIUS, 8, 6),
    new THREE.MeshBasicMaterial({ color: DOT_COLOR }),
    MAX_DOTS,
  );
  dots.frustumCulled = false;
  dots.count = 0;
  view.scene.add(dots);

  const loaded = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshLambertMaterial({ color: BALL_COLOR, transparent: true, opacity: LOADED_OPACITY, depthWrite: false }),
  );
  view.scene.add(loaded);

  // Marks where the ball will first touch something.
  const ghost = new THREE.Mesh(
    new THREE.SphereGeometry(1, 24, 16),
    new THREE.MeshBasicMaterial({ color: BALL_COLOR, transparent: true, opacity: GHOST_OPACITY, depthWrite: false }),
  );
  ghost.visible = false;
  view.scene.add(ghost);

  const dotMatrix = new THREE.Matrix4();

  // --- shot geometry -----------------------------------------------------------
  function recompute() {
    const direction = aimDirection(aim);
    const tip = { x: pivot.x + direction.x * BARREL_LENGTH, y: pivot.y + direction.y * BARREL_LENGTH, z: pivot.z + direction.z * BARREL_LENGTH };
    const origin = launchOrigin(tip, radius);
    const velocity = { x: direction.x * power, y: direction.y * power, z: direction.z * power };
    const points = sampleTrajectory({ position: origin, velocity, radius, maxPoints: MAX_DOTS });
    shot = { origin, velocity, points };

    view.aimBarrel(direction);
    view.followAim(aim);
    loaded.position.set(origin.x, origin.y, origin.z);
    loaded.scale.setScalar(radius);
    // Skip the first point: it is the loaded ball's center.
    for (let i = 1; i < points.length; i++) {
      dots.setMatrixAt(i - 1, dotMatrix.makeTranslation(points[i].x, points[i].y, points[i].z));
    }
    dots.instanceMatrix.needsUpdate = true;
    dirty = false;
  }

  // Cuts the arc off at the first thing in its way. Runs every frame: debris moves.
  function findImpact() {
    const hit = physics.firstHit(shot.points, radius);
    impact = hit && hit.position;
    dots.count = hit ? hit.index - 1 : shot.points.length - 1;
    ghost.visible = impact !== null;
    if (impact) {
      ghost.position.set(impact.x, impact.y, impact.z);
      ghost.scale.setScalar(radius);
    }
  }

  function update() {
    if (dirty) recompute();
    findImpact();
  }

  // --- controls ----------------------------------------------------------------
  function setPower(value) {
    if (!Number.isFinite(value)) throw new Error(`setPower: expected a number, got ${value}`);
    power = Math.min(POWER_MAX, Math.max(POWER_MIN, value));
    controls.power.value = String(Math.round(power));
    controls.powerValue.textContent = String(Math.round(power));
    dirty = true;
  }

  function setRadius(value) {
    if (!Number.isFinite(value)) throw new Error(`setRadius: expected a number, got ${value}`);
    const snapped = Math.round(value / RADIUS_STEP) * RADIUS_STEP;
    radius = Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, snapped));
    controls.radius.value = String(radius);
    controls.radiusValue.textContent = radius.toFixed(2);
    dirty = true;
  }

  function setWeight(value) {
    if (!Number.isFinite(value)) throw new Error(`setWeight: expected a number, got ${value}`);
    weight = Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(value)));
    controls.weight.value = String(weight);
    controls.weightValue.textContent = String(weight);
  }

  function aimAt(point) {
    assertVec3(point, 'aimAt point');
    aim = aimToward(pivot, point);
    dirty = true;
  }

  function fire() {
    const t = now();
    if (t - lastFire < COOLDOWN_MS) return false;
    lastFire = t;
    update(); // fire at the latest cursor position, even if it moved since the last frame
    const body = physics.fireBall({ position: shot.origin, velocity: shot.velocity, radius, density: weight });
    view.addBall(body, radius);
    const end = shot.points[shot.points.length - 1];
    tracked = { body, radius, weight, previous: { ...shot.origin }, arcEnd: { x: end.x, y: end.y, z: end.z }, landing: null };
    return true;
  }

  // Landing tracker: the first step the ball's center is at ground contact,
  // interpolate between the previous and current positions to y = radius.
  function afterStep() {
    if (!tracked || tracked.landing) return;
    if (!physics.isBallLive(tracked.body)) {
      // The ball was despawned (3.5). Its body is only disabled until the next quiet-period
      // collectGarbage, which is after this afterStep, so read it now; never again.
      tracked.gone ??= { mass: tracked.body.mass(), position: { ...tracked.body.translation() } };
      return;
    }
    const p = tracked.body.translation();
    const contact = tracked.radius + LANDING_EPSILON;
    if (p.y > contact) {
      tracked.previous = { x: p.x, y: p.y, z: p.z };
      return;
    }
    const a = tracked.previous;
    const drop = a.y - p.y;
    const f = drop > 0 ? Math.min(1, Math.max(0, (a.y - tracked.radius) / drop)) : 1;
    tracked.landing = { x: a.x + (p.x - a.x) * f, y: tracked.radius, z: a.z + (p.z - a.z) * f };
  }

  // --- DOM wiring ----------------------------------------------------------------
  controls.power.min = String(POWER_MIN);
  controls.power.max = String(POWER_MAX);
  controls.power.step = '1';
  controls.radius.min = String(RADIUS_MIN);
  controls.radius.max = String(RADIUS_MAX);
  controls.radius.step = String(RADIUS_STEP);
  controls.weight.min = String(WEIGHT_MIN);
  controls.weight.max = String(WEIGHT_MAX);
  controls.weight.step = '1';
  setPower(power);
  setRadius(radius);
  setWeight(weight);

  const canvas = view.canvas;
  const onPointerMove = (event) => {
    if (dragging || !aiming) return;
    aim = aimFromCursor(event.clientX, event.clientY, window.innerWidth, window.innerHeight);
    dirty = true;
  };
  const onPointerDown = (event) => { dragging = event.target instanceof HTMLInputElement; };
  const onPointerUp = () => { dragging = false; };
  const onClick = (event) => { if (aiming && event.button === 0) fire(); };
  const onWheel = (event) => {
    if (!aiming) return;
    event.preventDefault(); // the wheel sets power; it never scrolls or zooms the page
    const scale = event.deltaMode === 1 ? WHEEL_LINE_PIXELS : event.deltaMode === 2 ? WHEEL_PAGE_PIXELS : 1;
    setPower(power - event.deltaY * scale * POWER_PER_WHEEL_PIXEL);
  };
  const onKey = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '[') setRadius(radius - RADIUS_STEP);
    else if (event.key === ']') setRadius(radius + RADIUS_STEP);
    else if (event.key === ' ' && !aiming && !event.repeat) {
      event.preventDefault();
      fire();
    }
  };
  const onPowerInput = () => setPower(Number(controls.power.value));
  const onRadiusInput = () => setRadius(Number(controls.radius.value));
  const onWeightInput = () => setWeight(Number(controls.weight.value));
  // On window, not the canvas: the panels on top of it must not block aiming.
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('click', onClick);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKey);
  controls.power.addEventListener('input', onPowerInput);
  controls.radius.addEventListener('input', onRadiusInput);
  controls.weight.addEventListener('input', onWeightInput);

  update();

  return {
    update,
    afterStep,
    fire,
    setAiming(on) { aiming = on; },
    aimAt,
    setPower,
    setRadius,
    setWeight,
    state: () => ({
      power,
      radius,
      weight,
      aim: { ...aim },
      origin: { ...shot.origin },
      velocity: { ...shot.velocity },
      arcEnd: (({ x, y, z }) => ({ x, y, z }))(shot.points[shot.points.length - 1]),
      impact: impact && { ...impact },
      dots: dots.count,
    }),
    lastShot: () => {
      if (!tracked) return null;
      // A despawned ball's body may be freed: use the snapshot taken at removal (afterStep), if any.
      const live = tracked.gone ?? (physics.isBallLive(tracked.body)
        ? { mass: tracked.body.mass(), position: tracked.body.translation() }
        : null);
      if (!live) throw new Error('lastShot: the ball was removed before afterStep could snapshot it');
      return {
        arcEnd: { ...tracked.arcEnd },
        landing: tracked.landing && { ...tracked.landing },
        weight: tracked.weight,
        mass: live.mass,
        position: { x: live.position.x, y: live.position.y, z: live.position.z },
      };
    },
    dispose() {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('click', onClick);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      controls.power.removeEventListener('input', onPowerInput);
      controls.radius.removeEventListener('input', onRadiusInput);
      controls.weight.removeEventListener('input', onWeightInput);
      for (const mesh of [dots, loaded, ghost]) {
        view.scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
