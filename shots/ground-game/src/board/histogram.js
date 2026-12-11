// Bins for the 100-run histogram. Runs go from big losses to 50 yards, but most land
// between -4 and 20, so the middle is 2-yard bins and the two ends are open tails.
import { yardsShort } from './wording.js';

export const BIN_WIDTH = 2;
export const BIN_MIN = -4;
export const BIN_MAX = 20;

/**
 * @param {number[]} yards
 * @returns {{ lo: number, hi: number, count: number, label: string }[]}
 */
export function binYards(yards) {
  const edges = [-Infinity];
  for (let e = BIN_MIN; e <= BIN_MAX; e += BIN_WIDTH) edges.push(e);
  edges.push(Infinity);
  const bins = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i];
    const hi = edges[i + 1];
    let label;
    if (lo === -Infinity) label = `${yardsShort(hi - 1)} or less`;
    else if (hi === Infinity) label = `${yardsShort(lo)} or more`;
    else label = `${yardsShort(lo)} to ${yardsShort(hi - 1)}`;
    bins.push({ lo, hi, count: 0, label });
  }
  for (const y of yards) {
    if (!Number.isFinite(y)) throw new Error(`binYards: yards must be a finite number, got ${y}`);
    const bin = bins.find((b) => y >= b.lo && y < b.hi);
    bin.count++;
  }
  return bins;
}
