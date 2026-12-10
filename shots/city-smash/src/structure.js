// Structural integrity of the city: tracks which blocks are still frozen and
// decides which additional blocks must fall after some are released.
// Pure logic: no three.js, no DOM.
//
// Rules, applied as a fixpoint:
//   1. Connectivity: a frozen block with no face-adjacent (6-neighbour) path of
//      frozen blocks to y = 0 falls.
//   2. Support: within a building, if a layer's frozen count drops strictly
//      below supportThreshold x that layer's ORIGINAL block count, that layer
//      and every frozen block of that building above it fall.

export const SUPPORT_THRESHOLD = 0.4;

// Packed cell key: ((x + OFFSET) * SPAN + (z + OFFSET)) * HEIGHT + y.
// All terms stay well below 2^53, so keys are exact numbers (no string keys).
const OFFSET = 1 << 15;
const SPAN = 1 << 16;
const HEIGHT = 1 << 10;

function cellKey(x, y, z) {
  return ((x + OFFSET) * SPAN + (z + OFFSET)) * HEIGHT + y;
}

const STEP_X = SPAN * HEIGHT;
const STEP_Z = HEIGHT;
const NEIGHBOUR_STEPS = [STEP_X, -STEP_X, STEP_Z, -STEP_Z, 1, -1];

export function createStructure(blocks, { supportThreshold = SUPPORT_THRESHOLD } = {}) {
  if (!Array.isArray(blocks)) {
    throw new TypeError(`createStructure: expected a Block[] array, got ${typeof blocks}`);
  }
  if (typeof supportThreshold !== 'number' || !(supportThreshold >= 0 && supportThreshold <= 1)) {
    throw new RangeError(`createStructure: expected supportThreshold in [0, 1], got ${supportThreshold}`);
  }

  const count = blocks.length;
  const frozen = new Uint8Array(count).fill(1);
  const cellToId = new Map(); // packed cell key -> block id (frozen blocks only)
  const buildings = new Map(); // buildingId -> { ids, ground, layerOriginal, layerFrozen }
  let frozenTotal = count;

  blocks.forEach((block, index) => {
    if (block.id !== index) {
      throw new Error(`createStructure: expected blocks[${index}].id === ${index}, got ${block.id}`);
    }
    const { x, y, z } = block;
    if (!Number.isInteger(x) || !Number.isInteger(y) || !Number.isInteger(z)) {
      throw new Error(`createStructure: expected integer cell for block ${index}, got (${x}, ${y}, ${z})`);
    }
    // y and z keep one cell of margin so that a +-1 neighbour step never wraps
    // into an adjacent column's key.
    if (y < 0 || y > HEIGHT - 2 || x < -OFFSET || x >= OFFSET || z <= -OFFSET || z >= OFFSET - 1) {
      throw new RangeError(`createStructure: block ${index} cell (${x}, ${y}, ${z}) is outside the supported range`);
    }
    const key = cellKey(x, y, z);
    if (cellToId.has(key)) {
      throw new Error(`createStructure: blocks ${cellToId.get(key)} and ${index} share cell (${x}, ${y}, ${z})`);
    }
    cellToId.set(key, index);

    let building = buildings.get(block.buildingId);
    if (!building) {
      building = { ids: [], ground: [], layerOriginal: [], layerFrozen: [] };
      buildings.set(block.buildingId, building);
    }
    building.ids.push(index);
    if (y === 0) building.ground.push(index);
    building.layerOriginal[y] = (building.layerOriginal[y] ?? 0) + 1;
    building.layerFrozen[y] = (building.layerFrozen[y] ?? 0) + 1;
  });

  // Marks one block released. Caller guarantees it is currently frozen.
  function markReleased(id) {
    const block = blocks[id];
    frozen[id] = 0;
    frozenTotal--;
    cellToId.delete(cellKey(block.x, block.y, block.z));
    buildings.get(block.buildingId).layerFrozen[block.y]--;
  }

  // Scratch for the flood fill: reached[id] === stamp means "reached this pass".
  const reached = new Uint32Array(count);
  let stamp = 0;

  // Rule 1 for one building. Returns ids released.
  // ASSUMPTION: different buildings never touch (guaranteed by the city
  // generator), so a face neighbour found in cellToId always belongs to the
  // same building and the flood fill never leaks into another one.
  function applyConnectivity(building, out) {
    stamp++;
    const stack = [];
    for (const id of building.ground) {
      if (frozen[id]) {
        reached[id] = stamp;
        stack.push(id);
      }
    }
    while (stack.length > 0) {
      const block = blocks[stack.pop()];
      const key = cellKey(block.x, block.y, block.z);
      for (const step of NEIGHBOUR_STEPS) {
        const neighbour = cellToId.get(key + step);
        if (neighbour !== undefined && reached[neighbour] !== stamp) {
          reached[neighbour] = stamp;
          stack.push(neighbour);
        }
      }
    }
    let released = false;
    for (const id of building.ids) {
      if (frozen[id] && reached[id] !== stamp) {
        markReleased(id);
        out.push(id);
        released = true;
      }
    }
    return released;
  }

  // Rule 2 for one building: lowest under-supported layer takes everything above.
  function applySupport(building, out) {
    const { layerOriginal, layerFrozen } = building;
    let failing = -1;
    for (let y = 0; y < layerOriginal.length; y++) {
      if (layerOriginal[y] > 0 && layerFrozen[y] < supportThreshold * layerOriginal[y]) {
        failing = y;
        break;
      }
    }
    if (failing < 0) return false;
    let released = false;
    for (const id of building.ids) {
      if (frozen[id] && blocks[id].y >= failing) {
        markReleased(id);
        out.push(id);
        released = true;
      }
    }
    return released;
  }

  function release(ids) {
    // Validate everything first so a bad id leaves the structure untouched.
    for (const id of ids) {
      if (!Number.isInteger(id) || id < 0 || id >= count) {
        throw new RangeError(`release: unknown block id ${id}; expected an integer in [0, ${count - 1}]`);
      }
    }
    const touched = new Set();
    for (const id of ids) {
      if (!frozen[id]) continue;
      markReleased(id);
      touched.add(blocks[id].buildingId);
    }

    const cascade = [];
    for (const buildingId of touched) {
      const building = buildings.get(buildingId);
      let changed = true;
      while (changed) {
        const connectivity = applyConnectivity(building, cascade);
        const support = applySupport(building, cascade);
        changed = connectivity || support;
      }
    }
    return cascade.sort((a, b) => a - b);
  }

  return {
    release,
    isFrozen(id) {
      if (!Number.isInteger(id) || id < 0 || id >= count) {
        throw new RangeError(`isFrozen: unknown block id ${id}; expected an integer in [0, ${count - 1}]`);
      }
      return frozen[id] === 1;
    },
    frozenCount: () => frozenTotal,
  };
}
