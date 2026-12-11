// Seeded randomness. The sim must never call Math.random: same seed, same play.

/**
 * Copied from shots/city-smash/src/city.js (see "Reuse candidates" in the repo's CLAUDE.md).
 * @param {number} seed
 * @returns {() => number} uniform [0, 1)
 */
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

/**
 * An independent random stream for one player in one play. Separate streams keep a
 * change to one player from reshuffling everyone else's luck, so two runs on the same
 * seed stay comparable after a tweak.
 */
export function playerStream(seed, index) {
  if (!Number.isInteger(seed)) throw new Error(`playerStream: seed must be an integer, got ${seed}`);
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(index + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return mulberry32(h ^ (h >>> 13));
}

/** Bell-shaped noise in (-1.5, 1.5): three uniforms minus 1.5. */
export function bell(rand) {
  return rand() + rand() + rand() - 1.5;
}
