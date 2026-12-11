// How collapsing sections come down (no three.js, no DOM). structure.js decides WHAT falls;
// this decides how it moves.
//
// Released chunks are stacked boxes: let go in place, they can simply keep standing on each
// other. Two cases:
//   - dropped blocks hang over a hole, so gravity is enough. They only get a slight tumble.
//   - a toppled section still rests on its failed floor, so it has to be tipped. The whole
//     section turns about that floor as ONE piece, away from whatever still held it up.

// Max random tumble (rad/s) per axis for a dropped chunk.
export const DROP_TUMBLE = 0.3;
// How fast a toppling section turns (rad/s). 20 blocks up, 0.25 is 5 u/s.
export const TOPPLE_SPEED = 0.25;
// Closer to straight above its support than this (u), a section has no side to fall to: pick one at random.
const BALANCED = 0.25;

function assertRand(fn, rand) {
  if (typeof rand !== 'function') throw new Error(`${fn} expects rand to be a function returning [0, 1)`);
}

/**
 * Motion of a dropped chunk: no push, a slight tumble.
 * @param {() => number} rand uniform [0, 1) source (seeded in the app)
 * @returns {() => { velocity: {x,y,z}, angularVelocity: {x,y,z} }} for physics.releaseAsChunks
 */
export function dropMotion(rand) {
  assertRand('dropMotion', rand);
  const spin = () => (rand() * 2 - 1) * DROP_TUMBLE;
  return () => ({ velocity: { x: 0, y: 0, z: 0 }, angularVelocity: { x: spin(), y: spin(), z: spin() } });
}

/**
 * Motion of a toppling section's chunks: one rigid rotation about the failed floor.
 * @param {{ ids: number[], y: number, support: {x:number,z:number} }} topple from structure.release
 * @returns {(chunkCenter: {x,y,z}) => { velocity: {x,y,z}, angularVelocity: {x,y,z} }}
 */
export function toppleMotion({ ids, y, support }, blocks, rand) {
  assertRand('toppleMotion', rand);
  if (ids.length === 0) throw new Error('toppleMotion: the section has no blocks');
  let awayX = 0;
  let awayZ = 0;
  for (const id of ids) {
    awayX += blocks[id].x + 0.5 - support.x;
    awayZ += blocks[id].z + 0.5 - support.z;
  }
  let length = Math.hypot(awayX, awayZ);
  if (length / ids.length < BALANCED) {
    const angle = rand() * 2 * Math.PI;
    awayX = Math.cos(angle);
    awayZ = Math.sin(angle);
    length = 1;
  }
  // Turning about (up x away) carries whatever is above the pivot toward `away`.
  const wx = (awayZ / length) * TOPPLE_SPEED;
  const wz = (-awayX / length) * TOPPLE_SPEED;
  return (center) => {
    const rx = center.x - support.x;
    const ry = center.y - y;
    const rz = center.z - support.z;
    return {
      velocity: { x: -wz * ry, y: wz * rx - wx * rz, z: wx * ry }, // w x r
      angularVelocity: { x: wx, y: 0, z: wz },
    };
  };
}

/**
 * Lets go of everything structure.release said must fall.
 * @param {{ dropped: number[], toppled: Array<object> }} collapse
 * @returns {number[]} every id let go
 */
export function bringDown({ dropped, toppled }, { physics, blocks, rand }) {
  if (dropped.length > 0) physics.releaseAsChunks(dropped, { impulseFor: dropMotion(rand) });
  for (const topple of toppled) physics.releaseAsChunks(topple.ids, { impulseFor: toppleMotion(topple, blocks, rand) });
  return [...dropped, ...toppled.flatMap((topple) => topple.ids)];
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
