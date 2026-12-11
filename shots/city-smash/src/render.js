// three.js view of the world: renderer, camera behind the launcher, lights,
// ground, and every block as ONE InstancedMesh (instance index = block id, so
// later tasks can update a single block's matrix when it moves).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const SKY = 0xbfd8ea;
const GROUND = 0x6e7276;
const LAUNCHER = 0x2b2f36;
export const BALL_COLOR = 0xd2432f; // fired balls, and the launcher's loaded ball

// Camera sits behind, above and a little to the side of the launcher muzzle,
// looking down toward the target, so buildings show a front, a side and a roof
// instead of one face head-on (3.2: damage must read clearly).
const CAMERA_BEHIND = 10;
const CAMERA_ABOVE = 10;
const CAMERA_SIDE = 6; // toward the sun's side, so the faces we see are lit
const CAMERA_FOV = 60;
// Look-at point as a fraction of the way to the target (x/z) and of its height:
// pitched down enough that the launcher's barrel shows at the bottom of the frame.
const LOOK_AHEAD = 0.6;
const LOOK_HEIGHT = 0.3;
// The camera turns with the cannon by these fractions of its angle: enough to keep a wide shot or
// a high lob in view, and little enough that the arc stays roughly under the cursor.
const FOLLOW_YAW = 0.25;
const FOLLOW_PITCH = 0.4;
// It only tilts up for aims above this, so ordinary low shots keep the cannon in the frame.
const FOLLOW_PITCH_FROM = 15 * (Math.PI / 180);
const FOLLOW_SECONDS = 0.15; // time constant of the camera catching up
// Free camera: orbits a point this far ahead of where it was switched on, about the middle of the city.
const ORBIT_AHEAD = 60;
const ORBIT_MIN = 8;
const ORBIT_MAX = 160; // the fog closes in beyond this
const ORBIT_FLOOR = 1; // lowest the free camera goes
const GLIDE_SECONDS = 0.6; // returning to the cannon
// Direction from the scene toward the sun. Shadows make hollow interiors dark,
// so a hole reads as a dark gap instead of the same-colored back wall.
const SUN_DIRECTION = new THREE.Vector3(-30, 80, 45).normalize();
const SUN_DISTANCE = 200;
const SHADOW_MAP_SIZE = 2048;
// The barrel pivots at launcher.position and extends this far along the aim;
// the launcher (3.3) spawns balls at its tip.
export const BARREL_LENGTH = 2.6;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * @param {HTMLElement} container element the canvas fills
 * @param {{ blocks: Array<{id:number,x:number,y:number,z:number,color:number}>, launcher: { position: {x:number,y:number,z:number}, target: {x:number,y:number,z:number} } }} world
 */
export function createView(container, { blocks, launcher }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 120, 320);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x80868c, 0.9));
  scene.add(createSun(blocks, launcher));

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.MeshLambertMaterial({ color: GROUND }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const blockMesh = createBlockMesh(blocks);
  blockMesh.castShadow = true;
  blockMesh.receiveShadow = true;
  scene.add(blockMesh);

  const { group: launcherMesh, barrel } = createLauncherMesh(launcher);
  launcherMesh.traverse((object) => { object.castShadow = true; });
  scene.add(launcherMesh);

  const barrelDirection = new THREE.Vector3();
  /** Points the barrel along `direction` ({x,y,z}, any nonzero length), pivoting at launcher.position. */
  function aimBarrel(direction) {
    barrelDirection.set(direction.x, direction.y, direction.z);
    const length = barrelDirection.length();
    if (!(Number.isFinite(length) && length > 0)) throw new Error(`aimBarrel: direction must be a finite nonzero vector, got ${JSON.stringify(direction)}`);
    barrelDirection.divideScalar(length);
    barrel.quaternion.setFromUnitVectors(UP, barrelDirection);
    barrel.position.set(launcher.position.x, launcher.position.y, launcher.position.z).addScaledVector(barrelDirection, BARREL_LENGTH / 2);
  }
  aimBarrel({
    x: launcher.target.x - launcher.position.x,
    y: launcher.target.y - launcher.position.y,
    z: launcher.target.z - launcher.position.z,
  });

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, container.clientWidth / container.clientHeight, 0.1, 1000);
  const { position: muzzle, target } = launcher;
  const facing = new THREE.Vector3(target.x - muzzle.x, 0, target.z - muzzle.z).normalize();
  const side = new THREE.Vector3().crossVectors(facing, new THREE.Vector3(0, 1, 0)).normalize();
  camera.position
    .set(muzzle.x, muzzle.y + CAMERA_ABOVE, muzzle.z)
    .addScaledVector(facing, -CAMERA_BEHIND)
    .addScaledVector(side, CAMERA_SIDE);
  camera.lookAt(
    muzzle.x + (target.x - muzzle.x) * LOOK_AHEAD,
    target.y * LOOK_HEIGHT,
    muzzle.z + (target.z - muzzle.z) * LOOK_AHEAD,
  );

  // The camera at rest (aim straight ahead and low), and where it has turned to since.
  const restOffset = camera.position.clone().sub(muzzle);
  const restQuaternion = camera.quaternion.clone();
  const turned = { yaw: 0, pitch: 0 };
  const turnTo = { yaw: 0, pitch: 0 };
  const turnYaw = new THREE.Quaternion();
  const turnPitch = new THREE.Quaternion();
  const RIGHT = new THREE.Vector3(1, 0, 0);

  /** Turns the camera partway with the cannon's aim ({yaw, pitch}, see aim.js), smoothly. */
  function followAim({ yaw, pitch }) {
    turnTo.yaw = yaw * FOLLOW_YAW;
    turnTo.pitch = Math.max(0, pitch - FOLLOW_PITCH_FROM) * FOLLOW_PITCH;
  }

  function turnCamera(dt) {
    const step = 1 - Math.exp(-dt / FOLLOW_SECONDS);
    turned.yaw += (turnTo.yaw - turned.yaw) * step;
    turned.pitch += (turnTo.pitch - turned.pitch) * step;
    turnYaw.setFromAxisAngle(UP, -turned.yaw); // yaw turns toward +z, three's +y rotation away from it
    turnPitch.setFromAxisAngle(RIGHT, turned.pitch); // about the camera's own right
    camera.position.copy(restOffset).applyQuaternion(turnYaw).add(muzzle); // around the cannon
    camera.quaternion.copy(turnYaw).multiply(restQuaternion).multiply(turnPitch);
  }

  // --- free camera ------------------------------------------------------------
  let orbit = null; // OrbitControls while the free camera is on
  let glide = null; // { position, quaternion, t }: where it was when switched off, t 0..1 back to the cannon

  /** Free camera: drag to orbit, right-drag to slide, scroll to zoom. Off glides back to the cannon. */
  function setFreeCamera(on) {
    if (on === (orbit !== null)) return;
    if (on) {
      glide = null;
      // Creating it makes the camera face the target, so put that straight ahead: no jump.
      const target = camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(ORBIT_AHEAD).add(camera.position);
      orbit = new OrbitControls(camera);
      orbit.target.copy(target);
      orbit.enableDamping = true;
      orbit.screenSpacePanning = false; // slide along the ground, not up and down
      orbit.minDistance = ORBIT_MIN;
      orbit.maxDistance = ORBIT_MAX;
      orbit.update();
      orbit.connect(renderer.domElement);
    } else {
      orbit.dispose();
      orbit = null;
      glide = { position: camera.position.clone(), quaternion: camera.quaternion.clone(), t: 0 };
    }
  }

  function moveCamera(dt) {
    if (orbit) {
      orbit.update();
      if (camera.position.y < ORBIT_FLOOR) {
        camera.position.y = ORBIT_FLOOR;
        camera.lookAt(orbit.target);
      }
      return;
    }
    turnCamera(dt);
    if (!glide) return;
    glide.t = Math.min(1, glide.t + dt / GLIDE_SECONDS);
    const eased = glide.t * glide.t * (3 - 2 * glide.t);
    camera.position.lerpVectors(glide.position, camera.position, eased);
    camera.quaternion.slerpQuaternions(glide.quaternion, camera.quaternion.clone(), eased);
    if (glide.t === 1) glide = null;
  }

  // --- physics sync ---------------------------------------------------------
  // Last pose written per block (x, y, z, qx, qy, qz, qw), so a block that is
  // released but asleep doesn't force an instance-matrix re-upload every frame.
  const lastPose = new Float32Array(blocks.length * 7).fill(NaN);
  const poseMatrix = new THREE.Matrix4();
  const posePosition = new THREE.Vector3();
  const poseQuaternion = new THREE.Quaternion();
  const unitScale = new THREE.Vector3(1, 1, 1);

  const hidden = new Uint8Array(blocks.length); // removed debris whose instance is already scaled to 0
  const hiddenMatrix = new THREE.Matrix4().makeScale(0, 0, 0);

  /**
   * Copies the pose of every released block (physics.releasedIds(), not all blocks)
   * into its instance matrix, and hides blocks the physics removed from the world.
   * Sets `instanceMatrix.needsUpdate` only if something actually changed.
   * @returns {number} how many instances were rewritten
   */
  function syncBlocks(physics) {
    let rewritten = 0;
    for (const id of physics.releasedIds()) {
      if (hidden[id]) continue;
      if (physics.isRemoved(id)) {
        blockMesh.setMatrixAt(id, hiddenMatrix);
        hidden[id] = 1;
        rewritten++;
        continue;
      }
      const { position: p, rotation: q } = physics.getBlockPose(id);
      const base = id * 7;
      if (
        lastPose[base] === Math.fround(p.x) && lastPose[base + 1] === Math.fround(p.y) && lastPose[base + 2] === Math.fround(p.z) &&
        lastPose[base + 3] === Math.fround(q.x) && lastPose[base + 4] === Math.fround(q.y) &&
        lastPose[base + 5] === Math.fround(q.z) && lastPose[base + 6] === Math.fround(q.w)
      ) continue;
      lastPose[base] = p.x; lastPose[base + 1] = p.y; lastPose[base + 2] = p.z;
      lastPose[base + 3] = q.x; lastPose[base + 4] = q.y; lastPose[base + 5] = q.z; lastPose[base + 6] = q.w;
      blockMesh.setMatrixAt(id, poseMatrix.compose(posePosition.set(p.x, p.y, p.z), poseQuaternion.set(q.x, q.y, q.z, q.w), unitScale));
      rewritten++;
    }
    if (rewritten > 0) blockMesh.instanceMatrix.needsUpdate = true;
    return rewritten;
  }

  // --- balls ------------------------------------------------------------------
  const ballGeometry = new THREE.SphereGeometry(1, 24, 16);
  const ballMaterial = new THREE.MeshLambertMaterial({ color: BALL_COLOR });
  const balls = []; // { body, mesh }

  /** Adds a sphere mesh that follows a Rapier ball body. */
  function addBall(body, radius) {
    if (!(Number.isFinite(radius) && radius > 0)) throw new Error(`addBall: radius must be a positive number, got ${radius}`);
    const mesh = new THREE.Mesh(ballGeometry, ballMaterial);
    mesh.castShadow = true;
    mesh.scale.setScalar(radius);
    scene.add(mesh);
    balls.push({ body, mesh });
    syncBalls();
    return mesh;
  }

  /** Removes a ball's mesh from the scene (geometry and material are shared, so they stay). */
  function removeBall(body) {
    const index = balls.findIndex((ball) => ball.body === body);
    if (index === -1) throw new Error('removeBall: no ball mesh for that body');
    scene.remove(balls[index].mesh);
    balls.splice(index, 1);
  }

  function syncBalls() {
    for (const { body, mesh } of balls) {
      const p = body.translation();
      const q = body.rotation();
      mesh.position.set(p.x, p.y, p.z);
      mesh.quaternion.set(q.x, q.y, q.z, q.w);
    }
  }

  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  return {
    scene,
    camera,
    blockMesh,
    canvas: renderer.domElement,
    syncBlocks,
    addBall,
    removeBall,
    aimBarrel,
    followAim,
    setFreeCamera,
    /** `onFrame(dtSeconds)` runs before each render; dt is 0 on the first frame. */
    start(onFrame) {
      let previous = null;
      renderer.setAnimationLoop((now) => {
        const dt = previous === null ? 0 : (now - previous) / 1000;
        previous = now;
        if (onFrame) onFrame(dt);
        syncBalls();
        moveCamera(dt);
        renderer.render(scene, camera);
      });
    },
    dispose() {
      orbit?.dispose();
      renderer.setAnimationLoop(null);
      window.removeEventListener('resize', resize);
      scene.traverse((object) => {
        object.geometry?.dispose();
        object.material?.dispose();
        object.shadow?.dispose(); // the sun's 2048^2 shadow map
        if (object.isInstancedMesh) object.dispose(); // instance matrix/color buffers
      });
      renderer.dispose();
      renderer.forceContextLoss(); // New city makes a new context each time: don't wait for GC (browsers cap live contexts)
      renderer.domElement.remove();
    },
  };
}

// Directional sun whose orthographic shadow camera covers every block and the
// launcher (with margin for debris spreading out), aimed at their center.
function createSun(blocks, launcher) {
  const min = new THREE.Vector3(launcher.position.x, 0, launcher.position.z);
  const max = min.clone();
  for (const b of blocks) {
    min.min(new THREE.Vector3(b.x, b.y, b.z));
    max.max(new THREE.Vector3(b.x + 1, b.y + 1, b.z + 1));
  }
  const center = min.clone().add(max).multiplyScalar(0.5);
  const radius = max.distanceTo(min) / 2 + 12;

  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.copy(center).addScaledVector(SUN_DIRECTION, SUN_DISTANCE);
  // sun.target must be in the scene graph for its matrix to update. As the
  // sun's child it is positioned relative to the sun, so this puts it at `center`.
  sun.target.position.copy(center).sub(sun.position);
  sun.add(sun.target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  Object.assign(sun.shadow.camera, {
    left: -radius,
    right: radius,
    top: radius,
    bottom: -radius,
    near: SUN_DISTANCE - radius - 10,
    far: SUN_DISTANCE + radius + 10,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  return sun;
}

function createBlockMesh(blocks) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), blocks.length);
  // Moved blocks get their matrices rewritten from physics each frame (syncBlocks).
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Instances will move far from where they started; don't let a stale
  // bounding sphere cull the whole mesh.
  mesh.frustumCulled = false;

  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (const block of blocks) {
    matrix.makeTranslation(block.x + 0.5, block.y + 0.5, block.z + 0.5);
    mesh.setMatrixAt(block.id, matrix);
    mesh.setColorAt(block.id, color.setHex(block.color));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.instanceColor.needsUpdate = true;
  return mesh;
}

// A simple cannon: a pedestal up to the muzzle height and a barrel (aimed by createView's aimBarrel).
function createLauncherMesh({ position }) {
  const material = new THREE.MeshLambertMaterial({ color: LAUNCHER });
  const group = new THREE.Group();

  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(1.6, position.y, 1.6), material);
  pedestal.position.set(position.x, position.y / 2, position.z);
  group.add(pedestal);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, BARREL_LENGTH, 16), material);
  group.add(barrel);

  return { group, barrel };
}
