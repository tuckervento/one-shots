// Pure helpers for structural collapse (no three.js, no DOM).
//
// Released chunks are stacked boxes: dropped in place they can simply keep
// standing on each other. collapseImpulse gives each chunk of a failing
// section a small push away from its building's vertical axis plus a small
// random tumble, so the section destabilizes and actually comes down.

// Outward push (u/s) away from the building's vertical axis.
export const COLLAPSE_OUTWARD_SPEED = 1.5;
// Max tumble (rad/s) per axis.
export const COLLAPSE_TUMBLE = 0.6;

function assertXZ(point, name) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) {
    throw new Error(`${name} must have finite x and z, got ${JSON.stringify(point)}`);
  }
}

/**
 * @param {{x:number,y?:number,z:number}} chunkCenter world center of the chunk
 * @param {{x:number,z:number}} buildingCenter the building's vertical axis
 * @param {() => number} rand uniform [0, 1) source (seeded in the app)
 * @returns {{ velocity: {x:number,y:number,z:number}, angularVelocity: {x:number,y:number,z:number} }}
 *   A chunk exactly on the axis (e.g. the middle of a slab) gets no horizontal
 *   push: there is no outward direction for it.
 */
export function collapseImpulse(chunkCenter, buildingCenter, rand, { outward = COLLAPSE_OUTWARD_SPEED, tumble = COLLAPSE_TUMBLE } = {}) {
  assertXZ(chunkCenter, 'collapseImpulse chunkCenter');
  assertXZ(buildingCenter, 'collapseImpulse buildingCenter');
  if (typeof rand !== 'function') throw new Error('collapseImpulse expects rand to be a function returning [0, 1)');
  if (!(Number.isFinite(outward) && outward >= 0)) throw new Error(`collapseImpulse outward must be a number >= 0, got ${outward}`);
  if (!(Number.isFinite(tumble) && tumble >= 0)) throw new Error(`collapseImpulse tumble must be a number >= 0, got ${tumble}`);

  const dx = chunkCenter.x - buildingCenter.x;
  const dz = chunkCenter.z - buildingCenter.z;
  const distance = Math.hypot(dx, dz);
  const push = distance > 1e-9 ? outward / distance : 0;
  const spin = () => (rand() * 2 - 1) * tumble;
  return {
    velocity: { x: dx * push, y: 0, z: dz * push },
    angularVelocity: { x: spin(), y: spin(), z: spin() },
  };
}

/**
 * Ids of a building's ground-layer (y = 0) blocks. Throws if the building has
 * none, which means the id is wrong.
 */
export function groundLayerIds(blocks, buildingId) {
  const ids = blocks.filter((b) => b.buildingId === buildingId && b.y === 0).map((b) => b.id);
  if (ids.length === 0) throw new Error(`groundLayerIds: building ${buildingId} has no ground-layer blocks`);
  return ids;
}

/**
 * Id of the building with the most blocks (lowest id on a tie). Throws on no blocks.
 */
export function largestBuildingId(blocks) {
  if (blocks.length === 0) throw new Error('largestBuildingId: no blocks');
  const counts = new Map();
  for (const b of blocks) counts.set(b.buildingId, (counts.get(b.buildingId) ?? 0) + 1);
  let best = null;
  for (const [id, count] of counts) {
    if (best === null || count > best.count || (count === best.count && id < best.id)) best = { id, count };
  }
  return best.id;
}

/**
 * Horizontal center of every building's footprint, from its blocks' cells.
 * @returns {Map<number, {x:number, z:number}>} buildingId -> center
 */
export function buildingCenters(blocks) {
  const bounds = new Map();
  for (const b of blocks) {
    const box = bounds.get(b.buildingId);
    if (!box) bounds.set(b.buildingId, { minX: b.x, maxX: b.x + 1, minZ: b.z, maxZ: b.z + 1 });
    else {
      box.minX = Math.min(box.minX, b.x);
      box.maxX = Math.max(box.maxX, b.x + 1);
      box.minZ = Math.min(box.minZ, b.z);
      box.maxZ = Math.max(box.maxZ, b.z + 1);
    }
  }
  const centers = new Map();
  for (const [id, box] of bounds) centers.set(id, { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 });
  return centers;
}
