// Runs the same play many times. Always seeds 1 to n, so when a tweak changes the average
// it's the tweak and not the luck.
import { simulate } from './simulate.js';

const EXPLOSIVE = 10; // yards

/**
 * @returns {{ yards: number[], avg: number, se: number, stuffedPct: number, explosivePct: number }}
 *   `se` is the standard error of the average
 */
export function runBatch({ play, ratings, n = 100 }) {
  if (!(Number.isInteger(n) && n > 0)) throw new Error(`runBatch: n must be a positive whole number, got ${n}`);
  const yards = [];
  for (let seed = 1; seed <= n; seed++) yards.push(simulate({ play, ratings, seed, record: false }).result.yards);
  const avg = yards.reduce((a, b) => a + b, 0) / n;
  const variance = n > 1 ? yards.reduce((sum, y) => sum + (y - avg) ** 2, 0) / (n - 1) : 0;
  const percent = (test) => (yards.filter(test).length / n) * 100;
  return {
    yards,
    avg,
    se: Math.sqrt(variance / n),
    stuffedPct: percent((y) => y <= 0),
    explosivePct: percent((y) => y >= EXPLOSIVE),
  };
}
