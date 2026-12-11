// Where the defense lines up, given only where the offense is standing. It is never shown
// the drawn arrows or who carries the ball: that's what makes misdirection work.
import { DEFENSE_IDS, MAX_X } from './contract.js';

const LINE_DEPTH = -1.4; // offensive players in front of this count as on the line
const CHAIN_GAP = 2.4; // linemen further apart than this aren't one surface
const BACKFIELD_DEPTH = -9;
const SPLIT = 2.5; // this far outside the surface, a player is a receiver to cover
const MIN_SPACING = 1.2;
const MIN_DEPTH = 0.6; // the defense stays on its side of the ball

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * What the defense sees in a formation.
 *   mid, half: center and half-width of the blocking surface
 *   strong: +1 right, -1 left (ties go right)
 *   box: how many defenders the formation draws near the line, 6 to 9
 * @param {{ id: string, x: number, y: number }[]} offense
 */
export function readFormation(offense) {
  const center = offense.find((p) => p.id === 'C');
  if (!center) throw new Error('readFormation: the offense has no C');

  // The blocking surface: step outward from the center while the next lineman is close.
  let left = center.x;
  let right = center.x;
  const line = offense.filter((p) => p.y > LINE_DEPTH).sort((a, b) => a.x - b.x);
  for (const p of line) if (p.x > right && p.x - right <= CHAIN_GAP) right = p.x;
  for (const p of line.reverse()) if (p.x < left && left - p.x <= CHAIN_GAP) left = p.x;
  left = Math.min(left, center.x - 2);
  right = Math.max(right, center.x + 2);
  const mid = 0.25 * center.x + 0.75 * ((left + right) / 2);
  const half = Math.min(6, (right - left) / 2);

  const lean = offense.reduce((sum, p) => sum + clamp((p.x - center.x) / 6, -1, 1), 0);
  const strong = lean >= -1e-6 ? 1 : -1;
  const inBox = offense.filter((p) => Math.abs(p.x - mid) <= half + 2 && p.y > BACKFIELD_DEPTH).length;
  return { mid, half, strong, box: clamp(inBox - 2, 6, 9) };
}

/**
 * A 4-3 defense lined up against `offense`. Pure: same formation, same alignment.
 * @param {{ id: string, x: number, y: number }[]} offense any extra fields are ignored
 * @returns {{ id: string, x: number, y: number }[]} in DEFENSE_IDS order
 */
export function alignDefense(offense) {
  const { mid, half, strong, box } = readFormation(offense);
  const spots = {};
  const put = (id, x, y) => { spots[id] = { id, x, y }; };

  // Line: ends outside the surface, one tackle shaded to the strong side.
  put('DE1', mid - half - 0.7, 0.9);
  put('DE2', mid + half + 0.7, 0.9);
  const tackles = [mid + strong * Math.min(1.9, 0.45 * half), mid - strong * 0.9].sort((a, b) => a - b);
  put('DT1', tackles[0], 0.9);
  put('DT2', tackles[1], 0.9);

  // Linebackers.
  put('SAM', mid + strong * (0.8 * half + 0.3), 4.4);
  put('MIKE', mid + strong * 0.3, 4.4);
  put('WILL', mid - strong * 0.75 * half, 4.4);

  // Safeties: a heavy box walks the strong safety down; the heaviest brings both.
  if (box >= 8) put('SS', mid + strong * (half + 1.5), 5);
  else put('SS', mid + strong * 5, 9);
  if (box >= 9) put('FS', mid, 7);
  else put('FS', mid - strong * 3, 11);

  // Corners take the two widest receivers; with fewer, they sit off the edge.
  const split = offense
    .filter((p) => p.y > BACKFIELD_DEPTH && Math.abs(p.x - mid) > half + SPLIT)
    .sort((a, b) => Math.abs(b.x - mid) - Math.abs(a.x - mid));
  const [leftCorner, rightCorner] = cornerSpots(split.slice(0, 2), mid, half);
  put('CB1', leftCorner, 6);
  put('CB2', rightCorner, 6);

  // Anyone else split out pulls that side's outside linebacker out of the box, halfway to
  // the receiver; a second on the same side pulls the strong safety over.
  const slots = split.slice(2);
  for (const side of [-1, 1]) {
    const [first, second] = slots.filter((p) => Math.sign(p.x - mid) === side);
    if (first) {
      const edge = mid + side * half;
      put(side === strong ? 'SAM' : 'WILL', edge + 0.6 * (first.x - edge), 4.8);
    }
    if (second) put('SS', second.x, 7);
  }

  return spread(DEFENSE_IDS.map((id) => spots[id]));
}

function cornerSpots(receivers, mid, half) {
  const offEdge = half + 3;
  if (receivers.length === 0) return [mid - offEdge, mid + offEdge];
  if (receivers.length === 1) {
    const { x } = receivers[0];
    return x < mid ? [x, mid + offEdge] : [mid - offEdge, x];
  }
  return receivers.map((p) => p.x).sort((a, b) => a - b);
}

/** Pushes overlapping defenders apart and keeps everyone on the field. */
function spread(spots) {
  const out = spots.map((s) => ({ ...s }));
  const contain = (p) => {
    p.x = clamp(p.x, -MAX_X, MAX_X);
    p.y = Math.max(p.y, MIN_DEPTH);
  };
  out.forEach(contain);
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= MIN_SPACING - 1e-6) continue;
        const push = (MIN_SPACING - d) / 2;
        // Directly on top of each other: separate sideways, inward if against the edge.
        const ux = d > 1e-9 ? dx / d : a.x > 0 ? -1 : 1;
        const uy = d > 1e-9 ? dy / d : 0.3;
        a.x -= ux * push; a.y -= uy * push;
        b.x += ux * push; b.y += uy * push;
        contain(a);
        contain(b);
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}
