// Hard-coded test scene for the early tasks (1.1–1.3): one hollow building in
// front of the launcher. Task 3.2 replaces it with the generated city.
// Pure data (no three.js, no DOM) so it runs under `node --test`.
//
// Blocks follow PLAN.md's shared contract: 1 block = 1 world unit, Y up,
// ground surface at y = 0, cell (x, y, z) centered at (x+0.5, y+0.5, z+0.5),
// record = { id, x, y, z, buildingId, color } with id = index in the array.

// 14×14×24 = 2,544 blocks, enough for task 1.3's `?bench=2000`.
export const TEST_BUILDING = { width: 14, depth: 14, height: 24, slabEvery: 3 };

// Building spans x 30..43 and z -7..6, so it sits ~30 units in front of the
// launcher (at the origin, facing +x) and is centered on z = 0.
const ORIGIN = { x: 30, z: -7 };
const LAUNCHER_POSITION = { x: 0, y: 2, z: 0 };

const CONCRETE = 0xb8b2a7;
const WINDOW = 0x3e5c78;

/** @returns {{ blocks: Array<{id:number,x:number,y:number,z:number,buildingId:number,color:number}>, launcher: { position: {x:number,y:number,z:number}, target: {x:number,y:number,z:number} } }} */
export function makeTestScene() {
  const { width, depth, height, slabEvery } = TEST_BUILDING;
  const blocks = [];

  for (let y = 0; y < height; y++) {
    // Floor slab every `slabEvery` layers (including the ground floor), plus a roof.
    const isSlab = y % slabEvery === 0 || y === height - 1;
    for (let dz = 0; dz < depth; dz++) {
      for (let dx = 0; dx < width; dx++) {
        const onXFace = dx === 0 || dx === width - 1;
        const onZFace = dz === 0 || dz === depth - 1;
        const onWall = onXFace || onZFace;
        if (!onWall && !isSlab) continue; // hollow interior

        // Windows: alternating cells along each wall face, between slabs, never on corners.
        const along = onXFace ? dz : dx;
        const isWindow = onWall && !isSlab && !(onXFace && onZFace) && along % 2 === 1;

        const x = ORIGIN.x + dx;
        const z = ORIGIN.z + dz;
        blocks.push({
          id: blocks.length,
          x,
          y,
          z,
          buildingId: 0,
          color: shade(isWindow ? WINDOW : CONCRETE, x, y, z),
        });
      }
    }
  }

  return {
    blocks,
    launcher: {
      position: { ...LAUNCHER_POSITION },
      target: { x: ORIGIN.x + width / 2, y: height / 2, z: ORIGIN.z + depth / 2 },
    },
  };
}

// Deterministic per-cell brightness jitter (90–100%) for the voxel look.
function shade(color, x, y, z) {
  const hash = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
  const factor = 0.9 + 0.1 * ((hash % 1000) / 999);
  const r = Math.round(((color >> 16) & 0xff) * factor);
  const g = Math.round(((color >> 8) & 0xff) * factor);
  const b = Math.round((color & 0xff) * factor);
  return (r << 16) | (g << 8) | b;
}
