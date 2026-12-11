// Seeded procedural city generator. Pure data (no three.js, no DOM) so it runs
// under `node --test`. Follows PLAN.md's shared contract: 1 block = 1 world
// unit, Y up, ground surface at y = 0, record = { id, x, y, z, buildingId,
// color } with id = index in the blocks array and color = 0xRRGGBB.
//
// The launcher sits at the origin facing +x. The city is a grid of lots in
// front of it (x from CITY_START_X), centered on z = 0, separated by streets.

// Room for a full city: every lot built on.
export const MAX_BLOCKS = 25000;
export const LAUNCHER_CLEARANCE = 20;
export const LAUNCHER_POSITION = Object.freeze({ x: 0, y: 2, z: 0 });

const CITY_START_X = 30; // > LAUNCHER_CLEARANCE, leaving open ground around the launcher
const LOT_SIZE = 13; // largest footprint edge
const STREET = 3; // street width between lots
const PITCH = LOT_SIZE + STREET;
const COLUMNS = 4; // lots along x (front to back)
const ROWS = 5; // lots along z
const SPLIT_CHANCE = 0.3; // a lot holding two narrow buildings instead of one
const ALLEY = 2; // gap between the two (buildings must never touch, see structure.js)
const SLAB_EVERY = 3;
const MIN_FOOTPRINT = 9;
const MIN_HEIGHT = 6;
const MAX_HEIGHT = 40;

const PALETTES = [
  { name: 'concrete', wall: 0xb8b2a7, window: 0x3e5c78, trim: 0x8f8a82, roof: 0x77736c, windowStyle: 'alternate' },
  { name: 'brick', wall: 0xa6513a, window: 0x2f3b4a, trim: 0xc9bba5, roof: 0x5a3a30, windowStyle: 'alternate' },
  { name: 'sandstone', wall: 0xd2b98a, window: 0x4a5f6b, trim: 0xb09870, roof: 0x8c7a58, windowStyle: 'sparse' },
  { name: 'glass', wall: 0x5f8fb5, window: 0x9fd0ee, trim: 0x34506b, roof: 0x2c3f52, windowStyle: 'band' },
  { name: 'slate', wall: 0x6e747c, window: 0xe3c36b, trim: 0x4b5057, roof: 0x3a3e44, windowStyle: 'sparse' },
];

/**
 * @param {number} seed integer
 * @param {{ maxBlocks?: number, maxBuildingBlocks?: number }} [options]
 * @returns {{
 *   blocks: Array<{id:number,x:number,y:number,z:number,buildingId:number,color:number}>,
 *   buildings: Array<{id:number,x:number,z:number,width:number,depth:number,height:number,blockCount:number,palette:string}>,
 *   launcher: { position: {x:number,y:number,z:number}, target: {x:number,y:number,z:number} },
 * }}
 */
export function generateCity(seed, { maxBlocks = MAX_BLOCKS, maxBuildingBlocks = 3000 } = {}) {
  if (!Number.isInteger(seed)) throw new Error(`generateCity: seed must be an integer, got ${String(seed)}`);
  for (const [name, value] of [['maxBlocks', maxBlocks], ['maxBuildingBlocks', maxBuildingBlocks]]) {
    if (!Number.isInteger(value) || value < 1) throw new Error(`generateCity: ${name} must be a positive integer, got ${String(value)}`);
  }

  const rand = mulberry32(seed);
  const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1)); // inclusive

  // Lots in the grid, visited in shuffled order so a tight block budget doesn't
  // always starve the back rows.
  const lots = [];
  for (let col = 0; col < COLUMNS; col++) for (let row = 0; row < ROWS; row++) lots.push({ col, row });
  for (let i = lots.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [lots[i], lots[j]] = [lots[j], lots[i]];
  }

  const plots = []; // { x0, z0, width, depth, height, palette } in lot order
  const zStart = -Math.floor((ROWS * PITCH - STREET) / 2); // whole cells only

  for (const { col, row } of lots) {
    // Draw every random number up front so the stream doesn't depend on the budget path.
    const split = rand() < SPLIT_CHANCE;
    const splitAlongX = rand() < 0.5;
    const width = randInt(MIN_FOOTPRINT, LOT_SIZE);
    const depth = randInt(MIN_FOOTPRINT, LOT_SIZE);
    // Taller buildings tend toward the back: the height ceiling grows with column.
    const ceiling = Math.min(MAX_HEIGHT, 14 + Math.round(((MAX_HEIGHT - 14) * col) / (COLUMNS - 1)));
    const looks = [0, 1].map(() => ({ height: randInt(MIN_HEIGHT, ceiling), palette: PALETTES[randInt(0, PALETTES.length - 1)] }));
    const offX = rand();
    const offZ = rand();

    const lotX = CITY_START_X + col * PITCH;
    const lotZ = zStart + row * PITCH;
    if (split) {
      // Two buildings side by side fill the whole lot, with an alley between them.
      const near = Math.floor((LOT_SIZE - ALLEY) / 2);
      const far = LOT_SIZE - ALLEY - near;
      const second = near + ALLEY; // where the far one starts
      if (splitAlongX) {
        plots.push({ x0: lotX, z0: lotZ, width: near, depth: LOT_SIZE, ...looks[0] });
        plots.push({ x0: lotX + second, z0: lotZ, width: far, depth: LOT_SIZE, ...looks[1] });
      } else {
        plots.push({ x0: lotX, z0: lotZ, width: LOT_SIZE, depth: near, ...looks[0] });
        plots.push({ x0: lotX, z0: lotZ + second, width: LOT_SIZE, depth: far, ...looks[1] });
      }
    } else {
      const x0 = lotX + Math.floor(offX * (LOT_SIZE - width + 1));
      const z0 = lotZ + Math.floor(offZ * (LOT_SIZE - depth + 1));
      plots.push({ x0, z0, width, depth, ...looks[0] });
    }
  }

  // A city over budget gets lower all over, rather than losing the buildings that come last.
  let scale = 1;
  const heightOf = (plot) => Math.max(MIN_HEIGHT, Math.round(plot.height * scale));
  const total = () => plots.reduce((sum, plot) => sum + Math.min(maxBuildingBlocks, countBlocks(plot.width, plot.depth, heightOf(plot))), 0);
  while (total() > maxBlocks && scale > 0.1) scale -= 0.02;

  const blocks = [];
  const buildings = [];
  for (const plot of plots) build({ ...plot, height: heightOf(plot) });

  // Adds one building, unless it can't fit the block budgets.
  function build({ x0, z0, width, depth, height, palette }) {
    // Respect maxBuildingBlocks: shrink height first, then footprint.
    while (countBlocks(width, depth, height) > maxBuildingBlocks) {
      if (height > 4) height--;
      else if (width > 3 || depth > 3) {
        if (width >= depth) width--;
        else depth--;
      } else break;
    }
    const blockCount = countBlocks(width, depth, height);
    if (blockCount > maxBuildingBlocks) return; // cannot fit even the smallest building
    if (blocks.length + blockCount > maxBlocks) return; // would exceed the city budget

    const id = buildings.length;
    const start = blocks.length;
    emitBuilding(blocks, { id, x0, z0, width, depth, height, palette, seed });
    buildings.push({ id, x: x0, z: z0, width, depth, height, blockCount: blocks.length - start, palette: palette.name });
  }

  if (buildings.length === 0) {
    throw new Error(`generateCity: no building fits (maxBlocks=${maxBlocks}, maxBuildingBlocks=${maxBuildingBlocks})`);
  }

  const minX = Math.min(...buildings.map((b) => b.x));
  const maxX = Math.max(...buildings.map((b) => b.x + b.width));
  const tallest = Math.max(...buildings.map((b) => b.height));
  return {
    blocks,
    buildings,
    launcher: {
      position: { ...LAUNCHER_POSITION },
      target: { x: (minX + maxX) / 2, y: tallest / 2, z: 0 },
    },
  };
}

function isSlabLayer(y, height) {
  return y % SLAB_EVERY === 0 || y === height - 1;
}

function countBlocks(width, depth, height) {
  const ring = width * depth - Math.max(0, width - 2) * Math.max(0, depth - 2);
  let total = 0;
  for (let y = 0; y < height; y++) total += isSlabLayer(y, height) ? width * depth : ring;
  return total;
}

function emitBuilding(blocks, { id, x0, z0, width, depth, height, palette, seed }) {
  for (let y = 0; y < height; y++) {
    const slab = isSlabLayer(y, height);
    for (let dz = 0; dz < depth; dz++) {
      for (let dx = 0; dx < width; dx++) {
        const onXFace = dx === 0 || dx === width - 1;
        const onZFace = dz === 0 || dz === depth - 1;
        const onWall = onXFace || onZFace;
        if (!onWall && !slab) continue; // hollow interior

        const corner = onXFace && onZFace;
        const along = onXFace ? dz : dx;
        let base;
        if (y === height - 1) base = palette.roof;
        else if (slab) base = palette.trim;
        else if (!corner && isWindow(palette.windowStyle, along, y)) base = palette.window;
        else base = palette.wall;

        const x = x0 + dx;
        const z = z0 + dz;
        blocks.push({ id: blocks.length, x, y, z, buildingId: id, color: shade(base, x, y, z, seed) });
      }
    }
  }
}

function isWindow(style, along, y) {
  if (style === 'band') return true; // continuous glass between slabs
  if (style === 'sparse') return along % 3 === 1 && y % SLAB_EVERY === 2;
  return along % 2 === 1; // alternate
}

// Deterministic per-cell brightness jitter (90-100%) for the voxel look.
function shade(color, x, y, z, seed) {
  const hash = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791) ^ Math.imul(seed, 2654435761)) >>> 0;
  const factor = 0.9 + 0.1 * ((hash % 1000) / 999);
  const r = Math.round(((color >> 16) & 0xff) * factor);
  const g = Math.round(((color >> 8) & 0xff) * factor);
  const b = Math.round((color & 0xff) * factor);
  return (r << 16) | (g << 8) | b;
}

// Exported for main.js's seeded collapse impulses (one PRNG for the whole shot).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
