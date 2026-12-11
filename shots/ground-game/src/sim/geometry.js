// Small shared geometry helpers.

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** The point on segment a-b nearest to p. */
export function closestOnSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq, 0, 1);
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** The point nearest to p on a line through several points. */
export function closestOnLine(p, points) {
  let best = null;
  let bestGap = Infinity;
  for (let i = 1; i < points.length; i++) {
    const spot = closestOnSegment(p, points[i - 1], points[i]);
    const gap = distance(p, spot);
    if (gap < bestGap) {
      bestGap = gap;
      best = spot;
    }
  }
  if (best === null) throw new Error('closestOnLine: needs at least two points');
  return best;
}

export const distanceToLine = (p, points) => distance(p, closestOnLine(p, points));
