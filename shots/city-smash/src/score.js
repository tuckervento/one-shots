// Score (PLAN 3.4). Pure: no three.js, no DOM.
//
// A block counts once, the first time its center is more than MOVE_THRESHOLD
// units from home (its cell + 0.5). The score never decreases until reset().
//
// Cost: update() looks only at PENDING ids (released but not yet counted),
// never at all blocks. The caller feeds track() the ids it releases; ids
// that never move stay pending, which is bounded by the released count.
//
// API:
//   createScore(blocks, { threshold = MOVE_THRESHOLD }?) -> score
//   score.track(ids)           mark ids as released; unknown ids throw, counted ones are ignored
//   score.update(poseOf)       poseOf(id) -> { position:{x,y,z} }; returns the score
//   score.value()              current score
//   score.pendingCount()       ids still being watched
//   score.reset()              score 0, nothing pending
export const MOVE_THRESHOLD = 0.5;

export function createScore(blocks, { threshold = MOVE_THRESHOLD } = {}) {
  const home = blocks.map((b) => ({ x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 }));
  const counted = new Set();
  const pending = new Set();
  const limitSq = threshold * threshold;

  return {
    track(ids) {
      for (const id of ids) {
        if (!Number.isInteger(id) || id < 0 || id >= home.length) throw new Error(`score.track: unknown block id ${id}`);
        if (!counted.has(id)) pending.add(id);
      }
    },
    update(poseOf) {
      for (const id of pending) {
        const { position: p } = poseOf(id);
        const h = home[id];
        const dx = p.x - h.x;
        const dy = p.y - h.y;
        const dz = p.z - h.z;
        if (dx * dx + dy * dy + dz * dz > limitSq) {
          counted.add(id);
          pending.delete(id); // deleting the current entry during Set iteration is safe
        }
      }
      return counted.size;
    },
    value: () => counted.size,
    pendingCount: () => pending.size,
    reset() {
      counted.clear();
      pending.clear();
    },
  };
}
