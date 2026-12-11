// Structural integrity of the city: tracks which blocks are still frozen and
// decides which additional blocks must fall after some are released.
// Pure logic: no three.js, no DOM.
//
// Rules, applied per building as a fixpoint:
//   1. Reach: support starts at the ground (y = 0), travels UP for free and SIDEWAYS at a cost
//      of 1 per block (never down). A block whose cheapest support costs more than its limit
//      drops. Each limit is at least what the intact building needs, so nothing falls unprovoked,
//      and varies a little per block, so breaks are jagged instead of flat.
//   2. Overload: if a floor carries more than `overload` x its ORIGINAL load per block, it fails
//      and everything above it topples, along a ragged line. This brings down narrow towers.
//
//   createStructure(blocks, { overload = OVERLOAD }?) -> {
//     release(ids) -> { dropped: number[], toppled: Topple[] }   what else must fall now
//     isFrozen(id), frozenCount()
//   }
//   dropped: ids that lost their reach (they hang over a hole, so they fall straight down).
//   Topple:  { buildingId, ids, y, support: {x, z} }   a section resting on the failed floor `y`;
//            `support` is the center of what still held that floor up.

// Furthest a wall block may be, sideways, from a column standing on the ground: this, or 1 more.
export const WALL_REACH = 2;
// Interior floor blocks already reach out from the walls; they get this much beyond that.
export const FLOOR_SLACK = 2;
// A floor fails once each of its blocks carries this many times its original load.
export const OVERLOAD = 3;
// The ragged line a toppling section breaks along is up to this many blocks high.
const RAGGED = 3;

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
const SIDE_STEPS = [STEP_X, -STEP_X, STEP_Z, -STEP_Z];
const STEP_UP = 1;

// Fixed per-cell noise: the same building always breaks the same way.
function cellHash(x, y, z) {
  let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  return (h ^ (h >>> 12)) >>> 0;
}

export function createStructure(blocks, { overload = OVERLOAD } = {}) {
  if (!Array.isArray(blocks)) {
    throw new TypeError(`createStructure: expected a Block[] array, got ${typeof blocks}`);
  }
  if (typeof overload !== 'number' || !(overload > 1)) {
    throw new RangeError(`createStructure: expected overload > 1 (Infinity turns the rule off), got ${overload}`);
  }

  const count = blocks.length;
  const frozen = new Uint8Array(count).fill(1);
  const cellToId = new Map(); // packed cell key -> block id (frozen blocks only)
  const buildings = new Map(); // buildingId -> { ids, ground, layerFrozen, originalLoad }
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
      building = { ids: [], ground: [], layerFrozen: [], originalLoad: null };
      buildings.set(block.buildingId, building);
    }
    building.ids.push(index);
    if (y === 0) building.ground.push(index);
    building.layerFrozen[y] = (building.layerFrozen[y] ?? 0) + 1;
  });

  // cost[id]: sideways steps from id's nearest support, valid while reached[id] === stamp.
  const cost = new Int32Array(count);
  const reached = new Uint32Array(count);
  let stamp = 0;
  const limit = new Int32Array(count).fill(0x7fffffff); // unlimited until the intact costs are known

  // Marks every frozen block of a building that has support within its limit.
  // ASSUMPTION: different buildings never touch (guaranteed by the city generator), so a
  // neighbour found in cellToId always belongs to the same building.
  function spreadSupport(building) {
    stamp++;
    let current = []; // ids at the cost being processed
    let next = []; // ids one sideways step further
    const visit = (id, c, list) => {
      if (id === undefined || c > limit[id] || (reached[id] === stamp && cost[id] <= c)) return;
      reached[id] = stamp;
      cost[id] = c;
      list.push(id);
    };
    for (const id of building.ground) if (frozen[id]) visit(id, 0, current);
    for (let c = 0; current.length > 0; c++) {
      while (current.length > 0) {
        const id = current.pop();
        if (cost[id] !== c) continue; // found a cheaper way since it was queued
        const { x, y, z } = blocks[id];
        const key = cellKey(x, y, z);
        visit(cellToId.get(key + STEP_UP), c, current);
        for (const step of SIDE_STEPS) visit(cellToId.get(key + step), c + 1, next);
      }
      [current, next] = [next, current];
    }
  }

  // Blocks above each floor, per block of that floor (0 where the floor is gone).
  function loads(building) {
    const { layerFrozen } = building;
    const result = new Array(layerFrozen.length).fill(0);
    let above = 0;
    for (let y = layerFrozen.length - 1; y >= 0; y--) {
      const here = layerFrozen[y] ?? 0;
      if (here > 0) result[y] = above / here;
      above += here;
    }
    return result;
  }

  for (const [buildingId, building] of buildings) {
    spreadSupport(building);
    for (const id of building.ids) {
      if (reached[id] !== stamp) throw new Error(`createStructure: block ${id} of building ${buildingId} has no support even when intact`);
      const { x, y, z } = blocks[id];
      const intact = cost[id];
      limit[id] = intact === 0 ? WALL_REACH + (cellHash(x, y >> 1, z) % 2) : intact + FLOOR_SLACK;
    }
    building.originalLoad = loads(building);
  }

  // Marks one block released. Caller guarantees it is currently frozen.
  function markReleased(id) {
    const block = blocks[id];
    frozen[id] = 0;
    frozenTotal--;
    cellToId.delete(cellKey(block.x, block.y, block.z));
    buildings.get(block.buildingId).layerFrozen[block.y]--;
  }

  // Rule 1 for one building: releases whatever has lost its support.
  function applyReach(building, dropped) {
    spreadSupport(building);
    for (const id of building.ids) {
      if (frozen[id] && reached[id] !== stamp) {
        markReleased(id);
        dropped.push(id);
      }
    }
  }

  // Rule 2 for one building: the lowest overloaded floor topples everything above it.
  // Returns whether anything did.
  function applyOverload(buildingId, building, toppled) {
    const load = loads(building);
    const y = load.findIndex((value, floor) => building.originalLoad[floor] > 0 && value > overload * building.originalLoad[floor]);
    if (y < 0) return false;
    const support = { x: 0, z: 0 };
    let held = 0;
    for (const id of building.ids) {
      if (!frozen[id] || blocks[id].y !== y) continue;
      support.x += blocks[id].x + 0.5;
      support.z += blocks[id].z + 0.5;
      held++;
    }
    support.x /= held;
    support.z /= held;
    const above = (ragged) => building.ids.filter((id) => {
      const block = blocks[id];
      return frozen[id] && block.y >= y + (ragged ? cellHash(block.x, 0, block.z) % RAGGED : 0);
    });
    let ids = above(true);
    if (ids.length === 0) ids = above(false); // only stubs were left: take them too
    for (const id of ids) markReleased(id);
    toppled.push({ buildingId, ids, y, support });
    return true;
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

    const dropped = [];
    const toppled = [];
    for (const buildingId of touched) {
      const building = buildings.get(buildingId);
      do applyReach(building, dropped);
      while (applyOverload(buildingId, building, toppled));
    }
    return { dropped: dropped.sort((a, b) => a - b), toppled };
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
