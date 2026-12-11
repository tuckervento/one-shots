// Chunk partitioning for collapse debris (PLAN 2.3).
// Pure data: no three.js, no DOM, so it runs under `node --test`.
//
// Task 3.1 releases collapsed blocks as rigid chunks and gives each chunk
// exactly ONE box collider, so every chunk must be a completely filled
// axis-aligned box of cells that never mixes buildings.

export const MAX_CHUNK = 5;

// A cell is a world position; two blocks may never share one, even across buildings.
const cellKey = (x, y, z) => `${x}|${y}|${z}`;

/**
 * Greedily partition blocks into completely filled boxes.
 *
 * @param {Array<{id:number,x:number,y:number,z:number,buildingId:number}>} blocks
 *   any subset of Block records (may be empty, non-contiguous, multi-building)
 * @param {{ maxChunk?: number }} [options] maximum chunk size per axis
 * @returns {Array<{ ids: number[], min: {x:number,y:number,z:number}, size: {x:number,y:number,z:number}, buildingId: number }>}
 *   `ids` are the chunk's block ids ordered by (y, z, x) ascending, i.e. the
 *   same order the cells are visited in. Chunks are ordered by their first
 *   cell in (buildingId, y, z, x) order.
 */
export function partitionIntoChunks(blocks, { maxChunk = MAX_CHUNK } = {}) {
  if (!Number.isInteger(maxChunk) || maxChunk <= 0) {
    throw new Error(`partitionIntoChunks: maxChunk must be a positive integer, got ${maxChunk}`);
  }

  const byCell = new Map();
  for (const block of blocks) {
    const key = cellKey(block.x, block.y, block.z);
    const existing = byCell.get(key);
    if (existing) {
      throw new Error(
        `partitionIntoChunks: blocks ${existing.id} and ${block.id} occupy the same cell (${block.x}, ${block.y}, ${block.z}) (buildings ${existing.buildingId} and ${block.buildingId})`,
      );
    }
    byCell.set(key, block);
  }

  const sorted = [...byCell.values()].sort(
    (a, b) => a.buildingId - b.buildingId || a.y - b.y || a.z - b.z || a.x - b.x,
  );

  const assigned = new Set();
  // A cell is usable if it exists in this building and no chunk has taken it.
  const free = (b, x, y, z) => {
    const key = cellKey(x, y, z);
    return byCell.get(key)?.buildingId === b && !assigned.has(key);
  };

  const chunks = [];
  for (const start of sorted) {
    const { buildingId: b, x, y, z } = start;
    if (assigned.has(cellKey(x, y, z))) continue;

    let sx = 1;
    while (sx < maxChunk && free(b, x + sx, y, z)) sx++;

    let sz = 1;
    while (sz < maxChunk && rowFree(free, b, x, y, z + sz, sx)) sz++;

    let sy = 1;
    while (sy < maxChunk && slabFree(free, b, x, y + sy, z, sx, sz)) sy++;

    const ids = [];
    for (let dy = 0; dy < sy; dy++) {
      for (let dz = 0; dz < sz; dz++) {
        for (let dx = 0; dx < sx; dx++) {
          const key = cellKey(x + dx, y + dy, z + dz);
          assigned.add(key);
          ids.push(byCell.get(key).id);
        }
      }
    }
    chunks.push({ ids, min: { x, y, z }, size: { x: sx, y: sy, z: sz }, buildingId: b });
  }
  return chunks;
}

function rowFree(free, b, x, y, z, sx) {
  for (let dx = 0; dx < sx; dx++) if (!free(b, x + dx, y, z)) return false;
  return true;
}

function slabFree(free, b, x, y, z, sx, sz) {
  for (let dz = 0; dz < sz; dz++) if (!rowFree(free, b, x, y, z + dz, sx)) return false;
  return true;
}
